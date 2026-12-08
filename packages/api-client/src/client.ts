import type {
  AccountDeletionBlockerDto,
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
  ChatMessageDto,
  ChatReaction,
  ChatReactionDto,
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
  MyTicketDto,
  PayTicketOrderRequest,
  PaymentsConfigDto,
  PayoutAccountDto,
  PayoutEstimateDto,
  SandboxTokenizeCardInput,
  SavedPaymentMethodDto,
  TicketOrderDto,
  TicketSalesSummaryDto,
  UpdateTicketingRequest,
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
  CommunityBanDto,
  CommunityCardDto,
  CommunityDetailDto,
  CommunityDirectInviteDto,
  CommunityDirectoryQuery,
  CommunityInviteLinkDto,
  CommunityJoinRequestDto,
  CommunityMemberDto,
  CommunityPostDto,
  CommunityReplyDto,
  CommunityReportDto,
  CommunityRole,
  CreateCommunityInviteLinkInput,
  CreateCommunityPostRequest,
  CreateCommunityRequest,
  NotificationDto,
  ReportCommunityPostInput,
  SendCommunityDirectInviteInput,
  UpdateCommunityInput,
  UpdateCommunityPostModerationInput,
  AdminReportDto,
  AdminReportsQuery,
  AdminReportsResponse,
  BlockedUserDto,
  CreateReportInput,
  CreateReportResponse,
  RemoveContentInput,
  SuspendUserInput,
  UpdateReportInput,
  AdminMetricsDays,
  AdminMetricsDto,
  AnalyticsEventInput,
  AnalyticsPlatform,
} from "@festita/shared";

const ANALYTICS_EVENTS_PATH = "/api/v1/analytics/events";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
    /** Machine-readable reason (e.g. "sold_out", "payout_account_required"). */
    public readonly code?: string,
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
  /**
   * Sent as `X-Festita-Platform` on every request, so events the API records (sign-ups,
   * RSVPs) are attributed to the right app. Leave unset on web (the API defaults to "web").
   */
  platform?: AnalyticsPlatform;
}

export class FestitaClient {
  private readonly baseUrl: string;
  private readonly tokenStore?: TokenStore;
  private readonly fetchImpl: typeof fetch;
  private readonly credentials?: RequestCredentials;
  private readonly getAnonId?: () => string | null | Promise<string | null>;
  private readonly platform?: AnalyticsPlatform;

  constructor(options: FestitaClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.tokenStore = options.tokenStore;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.credentials = options.credentials;
    this.getAnonId = options.getAnonId;
    this.platform = options.platform;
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

    if (this.platform && !headers.has("x-festita-platform")) {
      headers.set("x-festita-platform", this.platform);
    }

    // Product analytics is cookieless: never attach the long-lived anon id to it.
    const anonId = this.getAnonId && path !== ANALYTICS_EVENTS_PATH ? await this.getAnonId() : null;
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
      let code: string | undefined;
      try {
        const errBody = (await response.json()) as {
          error?: string;
          message?: string;
          details?: unknown;
          code?: string;
        };
        if (errBody.error) message = errBody.error;
        else if (errBody.message) message = errBody.message;
        details = errBody.details;
        code = errBody.code;
      } catch {
        // non-JSON error body
      }
      throw new ApiError(response.status, message, details, code);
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

  // --- Account lifecycle ---

  /** Emails a reset link if the address has an account. Always resolves the same way (no account probing). */
  async requestPasswordReset(email: string): Promise<void> {
    await this.request<unknown>("/api/auth/request-password-reset", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  /** Sets a new password with the token from the reset email. Signs out every other session. */
  async resetPassword(token: string, newPassword: string): Promise<void> {
    await this.request<unknown>("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    });
  }

  /** Re-sends the verification link to the signed-in user's email. */
  async sendVerificationEmail(email: string): Promise<void> {
    await this.request<unknown>("/api/auth/send-verification-email", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  }

  /** What has to be resolved before the account can be deleted (empty when nothing). */
  async getAccountDeletionBlockers(): Promise<{ blockers: AccountDeletionBlockerDto[] }> {
    return this.request<{ blockers: AccountDeletionBlockerDto[] }>("/api/v1/me/deletion-blockers");
  }

  /**
   * Permanently deletes the signed-in account (password required for email accounts),
   * then drops the local session. Throws ApiError with code "invalid_password" or a
   * blocker code ("owns_community", "paid_event_has_sales", "has_upcoming_tickets").
   */
  async deleteAccount(password: string): Promise<void> {
    await this.request<void>("/api/v1/me", {
      method: "DELETE",
      body: JSON.stringify({ password }),
    });
    if (this.tokenStore) await this.tokenStore.clearTokens();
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

  /** Product analytics batch (≤ 20 events). Prefer AnalyticsQueue over calling this directly. */
  async sendAnalyticsEvents(
    events: AnalyticsEventInput[],
    options?: { keepalive?: boolean },
  ): Promise<{ recorded: number }> {
    return this.request<{ recorded: number }>(ANALYTICS_EVENTS_PATH, {
      method: "POST",
      body: JSON.stringify({ events }),
      keepalive: options?.keepalive,
    });
  }

  /** Platform admins only. */
  async getAdminMetrics(days: AdminMetricsDays = 7, options?: { signal?: AbortSignal }): Promise<AdminMetricsDto> {
    return this.request(`/api/v1/admin/metrics?days=${days}`, { signal: options?.signal });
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

  // --- Payments, tickets & payouts ---
  async getPaymentsConfig(): Promise<PaymentsConfigDto> {
    return this.request<PaymentsConfigDto>("/api/v1/payments/config");
  }

  /**
   * Sends card details straight to the sandbox provider's collector and returns a single-use
   * token. Real providers ship their own collectors (SDK fields or hosted pages) instead.
   */
  async tokenizeSandboxCard(
    tokenizeUrl: string,
    input: SandboxTokenizeCardInput,
  ): Promise<{ token: string; card: { brand: string; last4: string; expMonth: number; expYear: number } }> {
    const response = await this.fetchImpl(tokenizeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string; field?: string; token?: string };
    if (!response.ok) {
      throw new ApiError(response.status, body.error ?? "Check the card details.", undefined, body.field ?? "invalid_card");
    }
    return body as { token: string; card: { brand: string; last4: string; expMonth: number; expYear: number } };
  }

  async simulateSandboxPayment(simulateUrl: string, outcome: "succeed" | "fail" = "succeed"): Promise<void> {
    await this.fetchImpl(simulateUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ outcome }),
    });
  }

  async listSavedCards(): Promise<{ methods: SavedPaymentMethodDto[] }> {
    return this.request("/api/v1/payments/methods");
  }

  async deleteSavedCard(id: string): Promise<void> {
    await this.request<void>(`/api/v1/payments/methods/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  async getPayoutAccount(): Promise<{ account: PayoutAccountDto | null }> {
    return this.request("/api/v1/payouts/account");
  }

  async startPayoutOnboarding(returnUrl?: string): Promise<{ account: PayoutAccountDto }> {
    return this.request("/api/v1/payouts/account/onboarding", {
      method: "POST",
      body: JSON.stringify({ returnUrl }),
    });
  }

  async updateTicketing(slug: string, input: UpdateTicketingRequest): Promise<{ event: EventDetailDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/ticketing`, {
      method: "PUT",
      body: JSON.stringify(input),
    });
  }

  /** What the organizer keeps per ticket at `priceCents`, after Festita's fee and estimated card processing. */
  async estimatePayout(priceCents: number): Promise<PayoutEstimateDto> {
    return this.request(`/api/v1/payments/estimate?priceCents=${encodeURIComponent(String(priceCents))}`);
  }

  async getTicketSales(slug: string): Promise<TicketSalesSummaryDto> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/sales`);
  }

  async startTicketCheckout(slug: string, ticketTypeId?: string): Promise<{ order: TicketOrderDto }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/tickets/checkout`, {
      method: "POST",
      body: JSON.stringify({ ticketTypeId }),
    });
  }

  async getTicketOrder(orderId: string): Promise<{ order: TicketOrderDto }> {
    return this.request(`/api/v1/ticket-orders/${encodeURIComponent(orderId)}`);
  }

  async payTicketOrder(orderId: string, input: PayTicketOrderRequest): Promise<{ order: TicketOrderDto }> {
    return this.request(`/api/v1/ticket-orders/${encodeURIComponent(orderId)}/pay`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async cancelTicketOrder(orderId: string): Promise<{ order: TicketOrderDto }> {
    return this.request(`/api/v1/ticket-orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST" });
  }

  async refundTicket(orderId: string): Promise<{ order: TicketOrderDto }> {
    return this.request(`/api/v1/ticket-orders/${encodeURIComponent(orderId)}/refund`, { method: "POST" });
  }

  async listMyTickets(): Promise<{ tickets: MyTicketDto[] }> {
    return this.request("/api/v1/tickets/me");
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

  // --- Event chat ---
  /** The full chat timeline, oldest first. Needs an account. */
  async listChatMessages(slug: string): Promise<{ messages: ChatMessageDto[]; count: number }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/messages`);
  }

  async sendChatMessage(slug: string, body: string, replyToId?: string): Promise<{ message: { id: string } }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/messages`, {
      method: "POST",
      body: JSON.stringify({ body, replyToId }),
    });
  }

  async deleteChatMessage(slug: string, messageId: string): Promise<void> {
    await this.request(
      `/api/v1/events/${encodeURIComponent(slug)}/messages/${encodeURIComponent(messageId)}`,
      { method: "DELETE" },
    );
  }

  async toggleChatReaction(
    slug: string,
    messageId: string,
    emoji: ChatReaction,
  ): Promise<{ reactions: ChatReactionDto[] }> {
    return this.request(
      `/api/v1/events/${encodeURIComponent(slug)}/messages/${encodeURIComponent(messageId)}/reactions`,
      { method: "POST", body: JSON.stringify({ emoji }) },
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

  /** Generic image upload (community avatar, cover, thread/reply photos). */
  async uploadImage(
    file:
      | File
      | Blob
      | { uri: string; name: string; type: string }
      | { base64: string; name?: string; type?: string },
    kind: "cover" | "avatar" = "cover",
    filename = "image.jpg",
  ): Promise<{ url: string }> {
    const endpoint = `/api/v1/uploads/image?kind=${encodeURIComponent(kind)}`;
    if (typeof file === "object" && file !== null && "base64" in file) {
      return this.request<{ url: string }>(endpoint, {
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
    return this.request<{ url: string }>(endpoint, {
      method: "POST",
      body: form,
    });
  }

  // --- Communities ---
  async listCommunities(
    query: Partial<CommunityDirectoryQuery> = {},
    options?: { signal?: AbortSignal },
  ): Promise<{ communities: CommunityCardDto[]; cities: string[] }> {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") {
        params.set(k, String(v));
      }
    }
    const qs = params.toString();
    return this.request(`/api/v1/communities${qs ? `?${qs}` : ""}`, { signal: options?.signal });
  }

  async listMyCommunities(options?: { signal?: AbortSignal }): Promise<{
    communities: CommunityCardDto[];
    pendingInvites: CommunityDirectInviteDto[];
  }> {
    return this.request("/api/v1/communities/me", { signal: options?.signal });
  }

  async createCommunity(input: CreateCommunityRequest): Promise<{ community: CommunityDetailDto }> {
    return this.request("/api/v1/communities", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async getCommunity(slug: string, options?: { signal?: AbortSignal }): Promise<{ community: CommunityDetailDto }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}`, { signal: options?.signal });
  }

  async updateCommunity(slug: string, input: UpdateCommunityInput): Promise<{ community: CommunityDetailDto }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async archiveCommunity(slug: string): Promise<{ archived: boolean; cancelledEvents: number }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}`, {
      method: "DELETE",
    });
  }

  async markCommunitySeen(slug: string): Promise<{ ok: boolean }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/seen`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async joinCommunity(slug: string): Promise<{
    status: "joined" | "requested";
    community: CommunityDetailDto;
  }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/join`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async leaveCommunity(slug: string): Promise<void> {
    await this.request(`/api/v1/communities/${encodeURIComponent(slug)}/leave`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async updateCommunityPrefs(slug: string, muted: boolean): Promise<{ muted: boolean }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/preferences`, {
      method: "PATCH",
      body: JSON.stringify({ muted }),
    });
  }

  async redeemCommunityInviteLink(token: string): Promise<{ community: CommunityDetailDto }> {
    return this.request(`/api/v1/communities/invites/link/${encodeURIComponent(token)}/redeem`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async getCommunityInviteLinkPreview(token: string): Promise<{
    valid: boolean;
    community: { id: string; slug: string; name: string; accent: string; avatarUrl: string | null; memberCount: number } | null;
    reason?: string;
  }> {
    return this.request(`/api/v1/communities/invites/link/${encodeURIComponent(token)}`);
  }

  async respondCommunityDirectInvite(
    inviteId: string,
    action: "accept" | "decline",
  ): Promise<{ ok: boolean; communitySlug?: string }> {
    return this.request(`/api/v1/communities/invites/${encodeURIComponent(inviteId)}/respond`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  }

  // --- Community Feed, Posts, Polls, Replies, Reactions & Reports ---
  async listCommunityPosts(
    slug: string,
    options?: { limit?: number; signal?: AbortSignal },
  ): Promise<{ posts: CommunityPostDto[] }> {
    const qs = options?.limit ? `?limit=${options.limit}` : "";
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/posts${qs}`, {
      signal: options?.signal,
    });
  }

  async createCommunityPost(
    slug: string,
    input: CreateCommunityPostRequest,
  ): Promise<{ post: CommunityPostDto }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/posts`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async getCommunityPost(
    slug: string,
    postId: string,
  ): Promise<{ post: CommunityPostDto; replies: CommunityReplyDto[] }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}`,
    );
  }

  async moderateCommunityPost(
    slug: string,
    postId: string,
    input: UpdateCommunityPostModerationInput,
  ): Promise<{ post: CommunityPostDto }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
    );
  }

  async deleteCommunityPost(slug: string, postId: string): Promise<void> {
    await this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}`,
      { method: "DELETE" },
    );
  }

  async createCommunityReply(
    slug: string,
    postId: string,
    input: { body: string; imageUrl?: string | null },
  ): Promise<{ reply: CommunityReplyDto }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/replies`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  }

  async deleteCommunityReply(slug: string, postId: string, replyId: string): Promise<void> {
    await this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/replies/${encodeURIComponent(replyId)}`,
      { method: "DELETE" },
    );
  }

  async toggleCommunityPostReaction(
    slug: string,
    postId: string,
    emoji: ChatReaction,
  ): Promise<{ reactions: ChatReactionDto[] }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/reactions`,
      {
        method: "POST",
        body: JSON.stringify({ emoji }),
      },
    );
  }

  async voteCommunityPoll(
    slug: string,
    postId: string,
    optionId: string,
  ): Promise<{ post: CommunityPostDto }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/vote`,
      {
        method: "POST",
        body: JSON.stringify({ optionId }),
      },
    );
  }

  async reportCommunityPost(
    slug: string,
    postId: string,
    input: ReportCommunityPostInput,
  ): Promise<{ reportId: string }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/posts/${encodeURIComponent(postId)}/report`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  }

  // --- Community Members, Roles, Requests, Bans, Invites, Reports & Payouts ---
  async listCommunityMembers(slug: string): Promise<{
    members: CommunityMemberDto[];
    pendingRequests: CommunityJoinRequestDto[];
    bans: CommunityBanDto[];
  }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/members`);
  }

  async updateCommunityMemberRole(
    slug: string,
    userId: string,
    role: Exclude<CommunityRole, "owner">,
  ): Promise<{ ok: boolean }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}/role`,
      {
        method: "PATCH",
        body: JSON.stringify({ role }),
      },
    );
  }

  async removeCommunityMember(slug: string, userId: string): Promise<void> {
    await this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/members/${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
  }

  async banCommunityMember(slug: string, userId: string, reason?: string | null): Promise<{ ok: boolean }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/bans/${encodeURIComponent(userId)}`,
      {
        method: "POST",
        body: JSON.stringify({ reason: reason ?? null }),
      },
    );
  }

  async unbanCommunityMember(slug: string, userId: string): Promise<void> {
    await this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/bans/${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
  }

  async respondCommunityJoinRequest(
    slug: string,
    requestId: string,
    action: "approve" | "decline",
  ): Promise<{ ok: boolean }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/requests/${encodeURIComponent(requestId)}/respond`,
      {
        method: "POST",
        body: JSON.stringify({ action }),
      },
    );
  }

  async transferCommunityOwnership(slug: string, targetUserId: string): Promise<{ community: CommunityDetailDto }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/transfer-ownership`, {
      method: "POST",
      body: JSON.stringify({ targetUserId }),
    });
  }

  async listCommunityInviteLinks(slug: string): Promise<{ links: CommunityInviteLinkDto[] }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/invite-links`);
  }

  async createCommunityInviteLink(
    slug: string,
    input: CreateCommunityInviteLinkInput = {},
  ): Promise<{ link: CommunityInviteLinkDto }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/invite-links`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async revokeCommunityInviteLink(slug: string, linkId: string): Promise<void> {
    await this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/invite-links/${encodeURIComponent(linkId)}`,
      { method: "DELETE" },
    );
  }

  async sendCommunityDirectInvites(
    slug: string,
    input: SendCommunityDirectInviteInput,
  ): Promise<{ sentCount: number }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/invites`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async listCommunityReports(slug: string): Promise<{ reports: CommunityReportDto[] }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/reports`);
  }

  async resolveCommunityReport(
    slug: string,
    reportId: string,
    status: "resolved" | "dismissed",
  ): Promise<{ ok: boolean }> {
    return this.request(
      `/api/v1/communities/${encodeURIComponent(slug)}/reports/${encodeURIComponent(reportId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ status }),
      },
    );
  }

  async getCommunityPayoutAccount(slug: string): Promise<{ account: PayoutAccountDto | null }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/payouts/account`);
  }

  async startCommunityPayoutOnboarding(
    slug: string,
    returnUrl?: string,
  ): Promise<{ account: PayoutAccountDto }> {
    return this.request(`/api/v1/communities/${encodeURIComponent(slug)}/payouts/onboarding`, {
      method: "POST",
      body: JSON.stringify({ returnUrl }),
    });
  }

  getCommunityStreamUrl(slug: string): string {
    return `${this.baseUrl}/api/v1/communities/${encodeURIComponent(slug)}/stream`;
  }

  // --- Notifications Inbox ---
  async listNotifications(options?: { limit?: number; signal?: AbortSignal }): Promise<{
    notifications: NotificationDto[];
    unreadCount: number;
  }> {
    const qs = options?.limit ? `?limit=${options.limit}` : "";
    return this.request(`/api/v1/notifications${qs}`, { signal: options?.signal });
  }

  async markNotificationRead(id: string): Promise<{ unreadCount: number }> {
    return this.request(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async markAllNotificationsRead(): Promise<{ unreadCount: number }> {
    return this.request("/api/v1/notifications/read-all", {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async checkInAttendee(slug: string, tokenOrRsvpId: string): Promise<{ ok: boolean; checkedInAt: string }> {
    return this.request(`/api/v1/events/${encodeURIComponent(slug)}/check-in`, {
      method: "POST",
      body: JSON.stringify({ token: tokenOrRsvpId }),
    });
  }

  // --- Trust & Safety: reports and blocking ---
  /** Reports content or a person to the Festita team. Repeats while a report is open are deduped. */
  async createReport(input: CreateReportInput): Promise<CreateReportResponse> {
    return this.request("/api/v1/reports", { method: "POST", body: JSON.stringify(input) });
  }

  async listBlockedUsers(): Promise<{ blocks: BlockedUserDto[] }> {
    return this.request("/api/v1/blocks");
  }

  async blockUser(userId: string): Promise<{ block: BlockedUserDto }> {
    return this.request(`/api/v1/blocks/${encodeURIComponent(userId)}`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }

  async unblockUser(userId: string): Promise<void> {
    return this.request(`/api/v1/blocks/${encodeURIComponent(userId)}`, { method: "DELETE" });
  }

  // --- Platform admin (moderation) ---
  async getAdminStatus(): Promise<{ isAdmin: boolean }> {
    return this.request("/api/v1/admin/me");
  }

  async listAdminReports(query: AdminReportsQuery = {}, options?: { signal?: AbortSignal }): Promise<AdminReportsResponse> {
    const qs = new URLSearchParams();
    if (query.status) qs.set("status", query.status);
    if (query.targetType) qs.set("targetType", query.targetType);
    if (query.limit) qs.set("limit", String(query.limit));
    const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
    return this.request(`/api/v1/admin/reports${suffix}`, { signal: options?.signal });
  }

  async updateAdminReport(reportId: string, input: UpdateReportInput): Promise<{ report: AdminReportDto }> {
    return this.request(`/api/v1/admin/reports/${encodeURIComponent(reportId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  async removeReportedContent(input: RemoveContentInput): Promise<{ removed: boolean; resolvedReports: number }> {
    return this.request("/api/v1/admin/content/remove", { method: "POST", body: JSON.stringify(input) });
  }

  async suspendUser(
    userId: string,
    input: SuspendUserInput = {},
  ): Promise<{ userId: string; suspendedAt: string; resolvedReports: number }> {
    return this.request(`/api/v1/admin/users/${encodeURIComponent(userId)}/suspend`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async unsuspendUser(userId: string): Promise<{ userId: string }> {
    return this.request(`/api/v1/admin/users/${encodeURIComponent(userId)}/unsuspend`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  }
}
