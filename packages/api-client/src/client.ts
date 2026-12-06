import type {
  AuthResponse,
  AuthUser,
  BringItemDto,
  BroadcastDto,
  CloneEventInput,
  CreateCircleInput,
  CreateEventInput,
  DiscoveryQuery,
  EventCardDto,
  EventCommentDto,
  EventDetailDto,
  FriendCircleDto,
  FriendshipDto,
  LoginInput,
  MyScheduleDto,
  PollDto,
  RegisterInput,
  RsvpAttendeeDto,
  SendInvitesInput,
  UpdateCircleInput,
  UpdateEventInput,
  UpdateProfileInput,
  UpsertRsvpInput,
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
  getRefreshToken: () => string | null | Promise<string | null>;
  setTokens: (accessToken: string, refreshToken: string) => void | Promise<void>;
  clearTokens: () => void | Promise<void>;
}

export interface FestitaClientOptions {
  baseUrl: string;
  tokenStore?: TokenStore;
  fetchImpl?: typeof fetch;
  credentials?: RequestCredentials;
}

export class FestitaClient {
  private readonly baseUrl: string;
  private readonly tokenStore?: TokenStore;
  private readonly fetchImpl: typeof fetch;
  private readonly credentials?: RequestCredentials;
  private refreshPromise: Promise<boolean> | null = null;

  constructor(options: FestitaClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.tokenStore = options.tokenStore;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.credentials = options.credentials;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    allowRefresh = true,
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const token = this.tokenStore ? await this.tokenStore.getAccessToken() : null;
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: this.credentials,
    });

    if (response.status === 401 && allowRefresh && this.tokenStore) {
      const refreshed = await this.tryRefresh();
      if (refreshed) {
        return this.request<T>(path, init, false);
      }
    }

    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      let details: unknown;
      try {
        const errBody = (await response.json()) as { error?: string; details?: unknown };
        if (errBody.error) message = errBody.error;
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

  private async tryRefresh(): Promise<boolean> {
    if (!this.tokenStore) return false;
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const refreshToken = await this.tokenStore!.getRefreshToken();
        if (!refreshToken) return false;
        const response = await this.fetchImpl(`${this.baseUrl}/api/v1/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
          credentials: this.credentials,
        });
        if (!response.ok) {
          await this.tokenStore!.clearTokens();
          return false;
        }
        const data = (await response.json()) as AuthResponse;
        await this.tokenStore!.setTokens(data.accessToken, data.refreshToken);
        return true;
      } catch {
        return false;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  // --- Auth ---
  async register(input: RegisterInput): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }, false);
    if (this.tokenStore) await this.tokenStore.setTokens(res.accessToken, res.refreshToken);
    return res;
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    }, false);
    if (this.tokenStore) await this.tokenStore.setTokens(res.accessToken, res.refreshToken);
    return res;
  }

  async logout(): Promise<void> {
    const refreshToken = this.tokenStore ? await this.tokenStore.getRefreshToken() : null;
    try {
      await this.request("/api/v1/auth/logout", {
        method: "POST",
        body: JSON.stringify({ refreshToken: refreshToken ?? undefined }),
      }, false);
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

  // --- Events & Map Discovery ---
  async discoverEvents(query: Partial<DiscoveryQuery> = {}): Promise<{ events: EventCardDto[] }> {
    const params = new URLSearchParams();
    for (const [key, val] of Object.entries(query)) {
      if (val !== undefined && val !== null && val !== "") {
        params.set(key, String(val));
      }
    }
    const qs = params.toString();
    return this.request<{ events: EventCardDto[] }>(`/api/v1/events${qs ? `?${qs}` : ""}`);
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
    file: File | Blob | { uri: string; name: string; type: string },
    filename = "cover.jpg",
  ): Promise<{ url: string }> {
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
}
