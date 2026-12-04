import type {
  LoadoutSlotKey,
  MarketOfferDTO,
  PlayerProfileDTO,
} from '@neon-extract/shared';

const TOKEN_STORAGE_KEY = 'ne_guest_token';

export class ApiClient {
  private guestToken: string | null = localStorage.getItem(TOKEN_STORAGE_KEY);

  private async request<T>(
    path: string,
    method: 'GET' | 'POST' = 'GET',
    body?: unknown
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.guestToken) headers['Authorization'] = `Bearer ${this.guestToken}`;

    const res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      const msg = (data as { error?: string } | null)?.error || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data as T;
  }

  public async ensureGuestAuth(): Promise<PlayerProfileDTO> {
    const res = await this.request<{ guestToken: string; profile: PlayerProfileDTO }>(
      '/api/auth/guest',
      'POST',
      { guestToken: this.guestToken ?? undefined }
    );
    this.guestToken = res.guestToken;
    localStorage.setItem(TOKEN_STORAGE_KEY, res.guestToken);
    return res.profile;
  }

  public getProfile(): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/profile');
  }

  public stashEquip(instanceId: string, targetSlot: LoadoutSlotKey): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/stash/equip', 'POST', {
      instanceId,
      targetSlot,
    });
  }

  public stashUnequip(
    sourceSlot: LoadoutSlotKey,
    toBackpack?: { gridX: number; gridY: number; rotated: boolean }
  ): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/stash/unequip', 'POST', {
      sourceSlot,
      toBackpack,
    });
  }

  public moveToBackpack(
    stashSlot: number,
    gridX?: number,
    gridY?: number,
    rotated?: boolean
  ): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/stash/move-to-backpack', 'POST', {
      stashSlot,
      gridX,
      gridY,
      rotated,
    });
  }

  public moveBackpackItem(
    instanceId: string,
    gridX: number,
    gridY: number,
    rotated: boolean
  ): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/stash/move-backpack-item', 'POST', {
      instanceId,
      gridX,
      gridY,
      rotated,
    });
  }

  public moveToStash(
    backpackSlotOrId: number | string,
    stashSlot?: number
  ): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/stash/move-to-stash', 'POST', {
      backpackSlot: typeof backpackSlotOrId === 'number' ? backpackSlotOrId : undefined,
      instanceId: typeof backpackSlotOrId === 'string' ? backpackSlotOrId : undefined,
      stashSlot,
    });
  }

  public sellItem(instanceId: string): Promise<{
    creditsAdded: number;
    newCredits: number;
    profile: PlayerProfileDTO;
  }> {
    return this.request('/api/stash/sell', 'POST', { instanceId });
  }

  public resolveOverflow(
    instanceId: string,
    action: 'MOVE_TO_STASH' | 'SELL' | 'DISCARD'
  ): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/stash/resolve-overflow', 'POST', {
      instanceId,
      action,
    });
  }

  public sellValuables(): Promise<{
    creditsAdded: number;
    newCredits: number;
    profile: PlayerProfileDTO;
  }> {
    return this.request('/api/stash/sell-valuables', 'POST', {});
  }

  public getMarket(): Promise<{ stock: MarketOfferDTO[]; rotatesAtUnixMs: number }> {
    return this.request('/api/market');
  }

  public marketBuy(offerId: string, quantity = 1): Promise<PlayerProfileDTO> {
    return this.request<PlayerProfileDTO>('/api/market/buy', 'POST', { offerId, quantity });
  }

  public deploy(callsign: string): Promise<{
    wsUrl: string;
    raidTicket: string;
    instanceId: string;
  }> {
    return this.request('/api/deploy', 'POST', { callsign });
  }
}
