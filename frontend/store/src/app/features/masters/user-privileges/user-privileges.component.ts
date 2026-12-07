import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';
import { MasterService } from '../../../core/services/masters/master.service';
import { AuthStateService } from '../../../core/services/auth/auth-state.service';
import { SnackbarService } from '../../../core/services/ui/snackbar.service';

export interface PrivilegeRow {
  key: string;
  label: string;
  group: string;
  actions: string[];
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

@Component({
  selector: 'app-user-privileges',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './user-privileges.component.html',
  styleUrl: './user-privileges.component.css',
})
export class UserPrivilegesComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();

  users: any[] = [];
  selectedUserId: number | null = null;
  selectedUserRole = '';
  features: PrivilegeRow[] = [];
  groups: { name: string; items: PrivilegeRow[] }[] = [];

  loadingUsers = false;
  loadingPrivileges = false;
  saving = false;

  constructor(
    private masterService: MasterService,
    private authState: AuthStateService,
    private snackbar: SnackbarService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.loadUsers();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadUsers(): void {
    this.loadingUsers = true;
    this.masterService
      .getUsers()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          const list = Array.isArray(res) ? res : res?.data || [];
          this.users = list.filter(
            (u: any) =>
              u.is_active !== false &&
              u.is_active !== 0 &&
              (u.role_name || u.role) !== 'SUPER_ADMIN',
          );
          this.loadingUsers = false;

          if (this.users.length && !this.selectedUserId) {
            const firstStaff =
              this.users.find((u) => (u.role_name || u.role) !== 'ADMIN') ||
              this.users[0];
            this.selectedUserId = firstStaff.id;
            this.onUserChange();
          }
          this.cdr.markForCheck();
        },
        error: () => {
          this.loadingUsers = false;
          this.cdr.markForCheck();
        },
      });
  }

  onUserChange(): void {
    if (!this.selectedUserId) {
      this.features = [];
      this.groups = [];
      this.selectedUserRole = '';
      return;
    }

    this.loadingPrivileges = true;
    this.masterService
      .getUserPrivileges(Number(this.selectedUserId))
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.selectedUserRole = res?.user?.role_name || '';
          this.features = (res?.features || []).map((f: any) => ({
            key: f.key,
            label: f.label,
            group: f.group,
            actions: f.actions || ['view'],
            can_view: Boolean(f.can_view),
            can_add: Boolean(f.can_add),
            can_edit: Boolean(f.can_edit),
            can_delete: Boolean(f.can_delete),
          }));
          this.rebuildGroups();
          this.loadingPrivileges = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.loadingPrivileges = false;
          this.cdr.markForCheck();
        },
      });
  }

  private rebuildGroups(): void {
    const order = ['Dashboard', 'Masters', 'Transactions', 'Reports'];
    const map = new Map<string, PrivilegeRow[]>();
    for (const f of this.features) {
      if (!map.has(f.group)) map.set(f.group, []);
      map.get(f.group)!.push(f);
    }
    this.groups = Array.from(map.entries())
      .sort((a, b) => {
        const ia = order.indexOf(a[0]);
        const ib = order.indexOf(b[0]);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      })
      .map(([name, items]) => ({ name, items }));
  }

  supports(row: PrivilegeRow, action: 'view' | 'add' | 'edit' | 'delete'): boolean {
    return row.actions.includes(action);
  }

  onViewToggle(row: PrivilegeRow): void {
    if (!row.can_view) {
      row.can_add = false;
      row.can_edit = false;
      row.can_delete = false;
    }
  }

  onActionToggle(row: PrivilegeRow, action: 'add' | 'edit' | 'delete'): void {
    const enabled =
      (action === 'add' && row.can_add) ||
      (action === 'edit' && row.can_edit) ||
      (action === 'delete' && row.can_delete);
    if (enabled) {
      row.can_view = true;
    }
  }

  isRowAllChecked(row: PrivilegeRow): boolean {
    return row.actions.every((a) => {
      if (a === 'view') return row.can_view;
      if (a === 'add') return row.can_add;
      if (a === 'edit') return row.can_edit;
      if (a === 'delete') return row.can_delete;
      return true;
    });
  }

  toggleRowAll(row: PrivilegeRow, checked: boolean): void {
    row.can_view = checked && this.supports(row, 'view');
    row.can_add = checked && this.supports(row, 'add');
    row.can_edit = checked && this.supports(row, 'edit');
    row.can_delete = checked && this.supports(row, 'delete');
  }

  grantAll(): void {
    this.features.forEach((row) => this.toggleRowAll(row, true));
  }

  viewOnlyAll(): void {
    this.features.forEach((row) => {
      row.can_view = this.supports(row, 'view');
      row.can_add = false;
      row.can_edit = false;
      row.can_delete = false;
    });
  }

  clearAll(): void {
    this.features.forEach((row) => this.toggleRowAll(row, false));
  }

  savePrivileges(): void {
    if (!this.selectedUserId || this.saving) return;

    const normalizedRole = String(this.selectedUserRole || '')
      .toUpperCase()
      .replace(/[\s_-]+/g, '');
    const hasAnyEnabled = this.features.some(
      (f) => f.can_view || f.can_add || f.can_edit || f.can_delete,
    );
    if (normalizedRole !== 'ADMIN' && normalizedRole !== 'SUPERADMIN' && !hasAnyEnabled) {
      this.snackbar.error('Please select at least one privilege for this user');
      return;
    }

    this.saving = true;
    const payload = this.features.map((f) => ({
      feature_key: f.key,
      can_view: f.can_view,
      can_add: f.can_add,
      can_edit: f.can_edit,
      can_delete: f.can_delete,
    }));

    this.masterService
      .saveUserPrivileges(Number(this.selectedUserId), payload)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.saving = false;
          if (Number(this.selectedUserId) === Number(this.authState.user()?.id) && res?.privileges) {
            this.authState.updatePrivileges(res.privileges);
          }
          this.snackbar.success('User privileges saved successfully');
          this.cdr.markForCheck();
        },
        error: () => {
          this.saving = false;
          this.cdr.markForCheck();
        },
      });
  }
}
