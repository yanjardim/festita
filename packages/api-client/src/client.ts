import type {
  AuthResponse,
  AuthUser,
  BringItemDto,
  BroadcastDto,
  CampaignAnalyticsDto,
  CampaignTierConfigDto,
  CloneEventInput,
  CreateCampaignInput,
  CreateCircleInput,
  CreateEventInput,
  DiscoveryMetaDto,
  DiscoveryQuery,
  EventCardDto,
  EventCommentDto,
  EventDetailDto,
  EventSuggestQuery,
  EventSuggestResponseDto,
  FriendCircleDto,
  FriendshipDto,
  GeoPlaceDto,
  GeoSearchMode,
  IpLocationDto,
  LoginInput,
  MyScheduleDto,
  PollDto,
  PromotionCampaignDto,
  RegisterInput,
  RsvpAttendeeDto,
  SendInvitesInput,
  TrackSignalInput,
  UpdateCampaignInput,
  UpdateCircleInput,
  UpdateEventInput,
  UpdateInterestsInput,
  UpdateProfileInput,
  UpsertRsvpInput,
  UserInterestProfileDto,
  UserSummary,
} from "@festita/shared";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface TokenStore {
  getAccessToken: () => string | null | Promise<string | null>;
  getRefreshToken?: () => string | null | Promise<string | null>;
  setTokens: (accessToken: string, refreshToken?: string) => void | Promise<void>;
  clearTokens: () => void | Promise<void>;
  getCookieHeader?: () => string | null | Promise<string | null>;
}

export interface FestitaClientOptions {
  baseUrl: string;
  tokenStore?: TokenStore;
  fetchImpl?: typeof fetch;
  credentials?: RequestCredentials;
  getAnonId?: () => string | null | Promise<string | null>;
}

export class FestitaClient {
  private readonly baseUrl: string;
  private readonly tokenStore?: TokenStore;
  private readonly fetchImpl: typeof fetch;
  private readonly credentials?: RequestCredentials;
  private readonly getAnonId?: () => string | null | Promise<string | null>;

  constructor(options: FestitaClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.tokenStore = options.tokenStore;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.credentials = options.credentials;
    this.getAnonId = options.getAnonId;
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  resolveMediaUrl(url: string | null | undefined): string | null {
    if (!url) return null;
    if (url.startsWith("/")) {
      return `${this.baseUrl}${url}`;
    }
    return url;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const token = this.tokenStore ? await this.tokenStore.getAccessToken() : null;
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const cookieHeader = this.tokenStore?.getCookieHeader
      ? await this.tokenStore.getCookieHeader()
      : null;
    if (cookieHeader && !headers.has("Cookie")) {
      headers.set("Cookie", cookieHeader);
    }

    const anonId = this.getAnonId ? await this.getAnonId() : null;
    if (anonId && !headers.has("x-festita-anon-id")) {
      headers.set("x-festita-anon-id", anonId);
    }

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: this.credentials,
    });

    const refreshedAuthToken = response.headers.get("set-auth-token");
    if (refreshedAuthToken && this.tokenStore) {
      await this.tokenStore.setTokens(refreshedAuthToken);
    }

    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      let details: unknown;
      try {
        const errBody = (await response.json()) as {
          error?: string;
          message?: string;
          details?: unknown;
        };
        if (errBody.error) message = errBody.error;
        else if (errBody.message) message = errBody.message;
        details = errBody.details;
      } catch {
        // non-JSON error body
      }
      throw new ApiError(response.status, message, details);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      return (await response.json()) as T;
    }
    return (await response.text()) as T;
  }

  // --- Better Auth ---
  private async authRequest(path: string, payload: Record<string, unknown>): Promise<AuthResponse> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: this.credentials,
    });

    if (!response.ok) {
      let message = `Authentication failed (${response.status})`;
      let details: unknown;
      try {
        const errBody = (await response.json()) as {
          message?: string;
          error?: string;
          code?: string;
        };
        if (errBody.message) message = errBody.message;
        else if (errBody.error) message = errBody.error;
        details = errBody;
      } catch {
        // non-JSON error body
      }
      throw new ApiError(response.status, message, details);
    }

    const data = (await response.json()) as { token?: string; user?: AuthUser };
    const sessionToken = response.headers.get("set-auth-token") ?? data.token ?? "";
    if (sessionToken && this.tokenStore) {
      await this.tokenStore.setTokens(sessionToken);
    }

    // Hydrate full Festita profile (handle, avatarUrl, bio, homeCity, calendarToken)
    const { user } = await this.me();
    return { user, accessToken: sessionToken };
  }

  async register(input: RegisterInput): Promise<AuthResponse> {
    return this.authRequest("/api/auth/sign-up/email", {
      email: input.email,
      password: input.password,
      name: input.displayName,
      displayName: input.displayName,
      handle: input.handle,
      homeCity: input.homeCity,
      homeLatitude: input.homeLatitude,
      homeLongitude: input.homeLongitude,
    });
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    return this.authRequest("/api/auth/sign-in/email", {
      email: input.email,
      password: input.password,
    });
  }

  async logout(): Promise<void> {
    try {
      await this.request("/api/auth/sign-out", {
        method: "POST",
        body: JSON.stringify({}),
      });
    } finally {
      if (this.tokenStore) await this.tokenStore.clearTokens();
    }
  }

  async me(): Promise<{ user: AuthUser }> {
    return this.request<{ user: AuthUser }>("/api/v1/auth/me");
  }

  async updateProfile(input: UpdateProfileInput): Promise<{ user: AuthUser }> {
    return this.request<{ user: AuthUser }>("/api/v1/auth/me", {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  // --- Geocoding & Address Autocomplete ---
  async searchPlaces(
    q: string,
    opts?: {
      lat?: number;
      lng?: number;
      limit?: number;
      mode?: GeoSearchMode;
      lang?: string;
      signal?: AbortSignal;
    },
  ): Promise<{ places: GeoPlaceDto[] }> {
    const params = new URLSearchParams({ q });
    if (opts?.lat !== undefined) params.set("lat", String(opts.lat));
    if (opts?.lng !== undefined) params.set("lng", String(opts.lng));
    if (opts?.limit !== undefined) params.set("limit", String(opts.limit));
    if (opts?.mode !== undefined) params.set("mode", opts.mode);
    if (opts?.lang !== undefined) params.set("lang", opts.lang);
    return this.request<{ places: GeoPlaceDto[] }>(`/api/v1/geo/search?${params.toString()}`, {
      signal: opts?.signal,
    });
  }

  async reverseGeocode(
    lat: number,
    lng: number,
    options?: { signal?: AbortSignal },
  ): Promise<{ place: GeoPlaceDto | null }> {
    return this.request<{ place: GeoPlaceDto | null }>(
      `/api/v1/geo/reverse?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
      { signal: options?.signal },
    );
  }

  async getIpLocation(options?: { signal?: AbortSignal }): Promise<{ location: IpLocationDto | null }> {
    return this.request<{ location: IpLocationDto | null }>("/api/v1/geo/ip", {
      signal: options?.signal,
    });
  }

  async suggestEvents(
    query: Partial<EventSuggestQuery> & { q: string },
    options?: { signal?: AbortSignal },
  ): Promise<EventSuggestResponseDto> {
    const params = new URLSearchParams();
    for (const [key, val] of Object.entries(query)) {
      if (val !== undefined && val !== null && val !== "") {
        params.set(key, String(val));
      }
    }
    return this.request<EventSuggestResponseDto>(`/api/v1/events/suggest?${params.toString()}`, {
      signal: options?.signal,
    });
  }

  // --- Events & Map Discovery ---
  async discoverEvents(
    query: Partial<DiscoveryQuery> = {},
    options?: { signal?: AbortSignal },
  ): Promise<{ events: EventCardDto[]; meta?: DiscoveryMetaDto }> {
    const params = new URLSearchParams();
    for (const [key, val] of Object.entries(query)) {
      if (val !== undefined && val !== null && val !== "") {
        params.set(key, String(val));
      }
    }
    const qs = params.toString();
    return this.request<{ events: EventCardDto[]; meta?: DiscoveryMetaDto }>(
      `/api/v1/events${qs ? `?${qs}` : ""}`,
      {
        signal: options?.signal,
      },
    );
  }

  // --- Interests, Behavioral Signals & Self-Serve Promotion Campaigns ---
  async getMyInterests(): Promise<{ profile: UserInterestProfileDto }> {
    return this.request<{ profile: UserInterestProfileDto }>("/api/v1/profile/interests");
  }

  async updateMyInterests(
    input: Partial<UpdateInterestsInput>,
  ): Promise<{ profile: UserInterestProfileDto }> {
    return this.request<{ profile: UserInterestProfileDto }>("/api/v1/profile/interests", {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  async trackSignals(
    signals: TrackSignalInput[],
    anonId?: string,
  ): Promise<{ recorded: number }> {
    return this.request<{ recorded: number }>("/api/v1/signals", {
      method: "POST",
      body: JSON.stringify({ anonId, signals }),
    });
  }

  async listCampaignTiers(): Promise<{ tiers: CampaignTierConfigDto[] }> {
    return this.request<{ tiers: CampaignTierConfigDto[] }>("/api/v1/campaigns/tiers");
  }

  async listMyCampaigns(): Promise<{ campaigns: PromotionCampaignDto[] }> {
    return this.request<{ campaigns: PromotionCampaignDto[] }>("/api/v1/campaigns/me");
  }

  async getEventCampaigns(slug: string): Promise<{ campaigns: PromotionCampaignDto[] }> {
    return this.request<{ campaigns: PromotionCampaignDto[] }>(
      `/api/v1/events/${encodeURIComponent(slug)}/campaigns`,
    );
  }

  async createEventCampaign(
    slug: string,
    input: Partial<CreateCampaignInput>,
  ): Promise<{ campaign: PromotionCampaignDto }> {
    return this.request<{ campaign: PromotionCampaignDto }>(
      `/api/v1/events/${encodeURIComponent(slug)}/campaigns`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  }

  async updateCampaign(
    campaignId: string,
    input: UpdateCampaignInput,
  ): Promise<{ campaign: PromotionCampaignDto }> {
    return this.request<{ campaign: PromotionCampaignDto }>(
      `/api/v1/campaigns/${encodeURIComponent(campaignId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    );
  }

  async getCampaignAnalytics(campaignId: string): Promise<CampaignAnalyticsDto> {
    return this.request<CampaignAnalyticsDto>(
      `/api/v1/campaigns/${encodeURIComponent(campaignId)}/analytics`,
    );
  }

  async getEvent(slug: string, guestEmail?: string): Promise<{ event: EventDetailDto }> {
    const qs = guestEmail ? `?guestEmail=${encodeURIComponent(guestEmail)}` : "";
    return this.request<{ event: EventDetailDto }>(`/api/v1/events/${encodeURIComponent(slug)}${qs}`);
  }

  async createEvent(input: CreateEventInput): Promise<{ event: EventDetailDto }> {
    return this.request<{ event: EventDetailDto }>("/api/v1/events", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async updateEvent(slug: string, input: UpdateEventInput): Promise<{ event: EventDetailDto }> {
    return this.request<{ event: EventDetailDto }>(`/api/v1/events/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async cloneEvent(slug: string, input: CloneEventInput): Promise<{ event: EventDetailDto }> {
    return this.request<{ event: EventDetailDto }>(`/api/v1/events/${encodeURIComponent(slug)}/clone`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async deleteEvent(slug: string): Promise<void> {
    await this.request<void>(`/api/v1/events/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    });
  }

  // --- RSVPs & Invites ---
  async rsvp(
    slug: string,
    input: UpsertRsvpInput,
  ): Promise<{ rsvp: RsvpAttendeeDto; promotedWaitlist: boolean; event: EventDetailDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/rsvp`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async sendInvites(slug: string, input: SendInvitesInput): Promise<{ sentCount: number }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/invites`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  // --- Event Hub (Broadcasts, Polls, Bring List, Comments) ---
  async addBroadcast(slug: string, message: string, pinned = true): Promise<{ broadcast: BroadcastDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/broadcasts`, {
      method: "POST",
      body: JSON.stringify({ message, pinned }),
    });
  }

  async deleteBroadcast(slug: string, broadcastId: string): Promise<void> {
    await this.request(
      `/api/v1/events/${encodeURIComponent(slug)}/broadcasts/${encodeURIComponent(broadcastId)}`,
      { method: "DELETE" },
    );
  }

  async createPoll(
    slug: string,
    input: { question: string; options: string[]; allowMultiple?: boolean },
  ): Promise<{ poll: PollDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/polls`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async votePoll(slug: string, pollId: string, optionId: string): Promise<{ poll: PollDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/polls/${encodeURIComponent(pollId)}/vote`, {
      method: "POST",
      body: JSON.stringify({ optionId }),
    });
  }

  async deletePoll(slug: string, pollId: string): Promise<void> {
    await this.request(
      `/api/v1/events/${encodeURIComponent(slug)}/polls/${encodeURIComponent(pollId)}`,
      { method: "DELETE" },
    );
  }

  async addBringItem(
    slug: string,
    input: { label: string; quantity?: string },
  ): Promise<{ item: BringItemDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/bring-items`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async toggleClaimBringItem(
    slug: string,
    itemId: string,
    guestName?: string,
  ): Promise<{ item: BringItemDto }> {
    return this.request(
      `/api/v1/events/${encodeURIComponent(slug)}/bring-items/${encodeURIComponent(itemId)}/claim`,
      {
        method: "POST",
        body: JSON.stringify({ guestName }),
      },
    );
  }

  async deleteBringItem(slug: string, itemId: string): Promise<void> {
    await this.request(
      `/api/v1/events/${encodeURIComponent(slug)}/bring-items/${encodeURIComponent(itemId)}`,
      { method: "DELETE" },
    );
  }

  async addComment(
    slug: string,
    body: string,
    guestName?: string,
  ): Promise<{ comment: EventCommentDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/comments`, {
      method: "POST",
      body: JSON.stringify({ body, guestName }),
    });
  }

  async deleteComment(slug: string, commentId: string): Promise<void> {
    await this.request(
      `/api/v1/events/${encodeURIComponent(slug)}/comments/${encodeURIComponent(commentId)}`,
      { method: "DELETE" },
    );
  }

  // --- Calendar & Schedule ---
  async getMySchedule(): Promise<MyScheduleDto> {
    return this.request<MyScheduleDto>("/api/v1/calendar/me");
  }

  getEventIcsUrl(slug: string): string {
    return `${this.baseUrl}/api/v1/calendar/event/${encodeURIComponent(slug)}.ics`;
  }

  getEventStreamUrl(slug: string): string {
    return `${this.baseUrl}/api/v1/events/${encodeURIComponent(slug)}/stream`;
  }

  // --- Friends & Circles ---
  async listFriends(): Promise<{ friends: FriendshipDto[]; suggestions: UserSummary[] }> {
    return this.request("/api/v1/friends");
  }

  async searchUsers(q: string): Promise<{ users: UserSummary[] }> {
    return this.request(`/api/v1/friends/search?q=${encodeURIComponent(q)}`);
  }

  async sendFriendRequest(input: { targetUserId?: string; handle?: string }): Promise<{ friendship: FriendshipDto }> {
    return this.request("/api/v1/friends/request", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async respondFriendRequest(friendshipId: string, action: "accept" | "decline"): Promise<{ ok: boolean }> {
    return this.request(`/api/v1/friends/${encodeURIComponent(friendshipId)}/respond`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  }

  async listCircles(): Promise<{ circles: FriendCircleDto[] }> {
    return this.request("/api/v1/circles");
  }

  async createCircle(input: CreateCircleInput): Promise<{ circle: FriendCircleDto }> {
    return this.request("/api/v1/circles", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async updateCircle(circleId: string, input: UpdateCircleInput): Promise<{ circle: FriendCircleDto }> {
    return this.request(`/api/v1/circles/${encodeURIComponent(circleId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async deleteCircle(circleId: string): Promise<void> {
    await this.request(`/api/v1/circles/${encodeURIComponent(circleId)}`, {
      method: "DELETE",
    });
  }

  // --- Media Uploads ---
  async uploadCover(
    file:
      | File
      | Blob
      | { uri: string; name: string; type: string }
      | { base64: string; name?: string; type?: string },
    filename = "cover.jpg",
  ): Promise<{ url: string }> {
    if (typeof file === "object" && file !== null && "base64" in file) {
      return this.request<{ url: string }>("/api/v1/uploads/cover", {
        method: "POST",
        body: JSON.stringify({
          base64: file.base64,
          mimeType: file.type ?? "image/jpeg",
          filename: file.name ?? filename,
        }),
      });
    }
    const form = new FormData();
    if (typeof file === "object" && file !== null && "uri" in file) {
      form.append("file", file as unknown as Blob);
    } else {
      form.append("file", file, filename);
    }
    return this.request<{ url: string }>("/api/v1/uploads/cover", {
      method: "POST",
      body: form,
    });
  }

  async uploadAvatar(
    file:
      | File
      | Blob
      | { uri: string; name: string; type: string }
      | { base64: string; name?: string; type?: string },
    filename = "avatar.jpg",
  ): Promise<{ url: string; user: AuthUser }> {
    if (typeof file === "object" && file !== null && "base64" in file) {
      return this.request<{ url: string; user: AuthUser }>("/api/v1/uploads/avatar", {
        method: "POST",
        body: JSON.stringify({
          base64: file.base64,
          mimeType: file.type ?? "image/jpeg",
          filename: file.name ?? filename,
        }),
      });
    }
    const form = new FormData();
    if (typeof file === "object" && file !== null && "uri" in file) {
      form.append("file", file as unknown as Blob);
    } else {
      form.append("file", file, filename);
    }
    return this.request<{ url: string; user: AuthUser }>("/api/v1/uploads/avatar", {
      method: "POST",
      body: form,
    });
  }
}
