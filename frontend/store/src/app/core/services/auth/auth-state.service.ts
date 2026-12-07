import { computed, Injectable, signal } from '@angular/core';

export type PrivilegeAction = 'view' | 'add' | 'edit' | 'delete';

export interface FeaturePrivilege {
  view: boolean;
  add: boolean;
  edit: boolean;
  delete: boolean;
}

export type PrivilegeMap = Record<string, FeaturePrivilege>;
@Injectable({
  providedIn: 'root',
})
export class AuthStateService {

  private _user = signal<any | null>(null);
  private _token = signal<string | null>(null);

  //  READONLY SIGNALS
  user = this._user.asReadonly();
  token = this._token.asReadonly();

  //  DERIVED STATE
  isLoggedIn = computed(() => !!this._token());

  //  ROLE (IMPORTANT)
  role = computed(() => this._user()?.role || this._user()?.role_name || null);

  isAdminOrSuperAdmin = computed(() => {
    const r = this.role();
    return r === 'ADMIN' || r === 'SUPER_ADMIN';
  });

  privileges = computed<PrivilegeMap>(() => this._user()?.privileges || {});

  // ROLE CHECK
  hasRole = (roles: string[]) =>
    computed(() => roles.includes(this.role() || ''));

  hasPrivilege(featureKey?: string, action: PrivilegeAction = 'view'): boolean {
    const normalizedRole = String(this.role() || '')
      .toUpperCase()
      .replace(/[\s_-]+/g, '');
    if (normalizedRole === 'SUPERADMIN' || !featureKey) return true;

    const savedPrivileges = this._user()?.privileges as PrivilegeMap | undefined;
    if (normalizedRole === 'ADMIN') {
      const hasAnyEnabled =
        !!savedPrivileges &&
        Object.values(savedPrivileges).some(
          (p) => !!(p?.view || p?.add || p?.edit || p?.delete),
        );
      if (!hasAnyEnabled) {
        return true;
      }
    }

    return !!savedPrivileges?.[featureKey]?.[action];
  }

  // LOGIN
  setAuth(res: any) {
    this._token.set(res.accessToken);
    this._user.set(res.user);

    localStorage.setItem('token', res.accessToken);
    localStorage.setItem('user', JSON.stringify(res.user));
  }

  updatePrivileges(privileges: PrivilegeMap) {
    const cur = this._user();
    if (!cur) return;
    const updated = { ...cur, privileges: privileges || {} };
    this._user.set(updated);
    localStorage.setItem('user', JSON.stringify(updated));
  }

  // INIT (ON APP START)
  initAuth() {
    const token = localStorage.getItem('token');
    const user = localStorage.getItem('user');

    if (token) this._token.set(token);
    if (user) {
      try {
        this._user.set(JSON.parse(user));
      } catch {
        this._user.set(null);
      }
    }
  }

  // LOGOUT
  logout() {
    this._token.set(null);
    this._user.set(null);

    localStorage.clear();
  }
}
