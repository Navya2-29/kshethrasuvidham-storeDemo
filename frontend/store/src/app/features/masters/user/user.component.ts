import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, inject, OnChanges, OnInit, SimpleChanges, ViewChild, ViewEncapsulation } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, Validators } from '@angular/forms';
import { MasterService } from '../../../core/services/masters/master.service';
import { USER_FIELDS } from '../models/user.fields';
import { DynamicFormComponent } from '../../../shared/components/dynamic-form/dynamic-form.component';
import { DynamicTableComponent } from '../../../shared/components/dynamic-table/dynamic-table.component';
import { MasterLayoutComponent } from '../master-layout/master-layout.component';
import { USER_COLUMNS } from '../models/user.columns';
import { AuthStateService } from '../../../core/services/auth/auth-state.service';
import { SnackbarService } from '../../../core/services/ui/snackbar.service';
import { HasPrivilegeDirective } from '../../../shared/directives/has-privilege.directive';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PrivilegeRow } from '../user-privileges/user-privileges.component';

const DEFAULT_PRIVILEGE_FEATURES = [
  { key: 'dashboard', label: 'Dashboard', group: 'Dashboard', actions: ['view'] },
  { key: 'master_supplier', label: 'Supplier Details', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_category', label: 'Category Master', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_product', label: 'Product Master', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_book', label: 'Author / Publisher Master', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_user', label: 'User Management', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_settings', label: 'Settings', group: 'Masters', actions: ['view', 'edit'] },
  { key: 'txn_opening', label: 'Opening Stock', group: 'Transactions', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'txn_direct_entry', label: 'Direct Entry', group: 'Transactions', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'txn_purchase', label: 'Purchase', group: 'Transactions', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'txn_purchase_return', label: 'Purchase Return List', group: 'Transactions', actions: ['view'] },
  { key: 'txn_damage', label: 'Damage List', group: 'Transactions', actions: ['view', 'add', 'delete'] },
  { key: 'txn_stock_transfer', label: 'Stock Transfer', group: 'Transactions', actions: ['view', 'add'] },
  { key: 'txn_quick_sales', label: 'Quick Sales', group: 'Transactions', actions: ['view', 'add'] },
  { key: 'txn_sales_list', label: 'Sales List', group: 'Transactions', actions: ['view', 'delete'] },
  { key: 'txn_cancelled_sales', label: 'Cancelled Bills', group: 'Transactions', actions: ['view'] },
  { key: 'txn_sales', label: 'Sales', group: 'Transactions', actions: ['view', 'add', 'delete'] },
  { key: 'report_sales', label: 'Sales Report', group: 'Reports', actions: ['view'] },
  { key: 'report_sales_bill', label: 'Sales Bill Register', group: 'Reports', actions: ['view'] },
  { key: 'report_item_sales', label: 'Item-Wise Sales Report', group: 'Reports', actions: ['view'] },
  { key: 'report_user_sales', label: 'Userwise Report', group: 'Reports', actions: ['view'] },
  { key: 'report_purchase', label: 'Purchase Report', group: 'Reports', actions: ['view'] },
  { key: 'report_purchase_bill', label: 'Purchase Bill Register', group: 'Reports', actions: ['view'] },
  { key: 'report_purchase_return', label: 'Purchase Return Report', group: 'Reports', actions: ['view'] },
];

@Component({
  selector: 'app-user',
  standalone: true,
  imports: [CommonModule, FormsModule, DynamicFormComponent, DynamicTableComponent, MasterLayoutComponent, HasPrivilegeDirective],
  templateUrl: './user.component.html',
  styleUrl: './user.component.css',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserComponent implements OnInit {
     // =========================
  // CORE
  // =========================
  private destroyRef = inject(DestroyRef);

  form!: FormGroup;

  fields = USER_FIELDS; // NEVER mutate directly
  columns = USER_COLUMNS;

  users: any[] = [];

  loading = false;
  editMode = false;
  editId: number | null = null;

  loggedUser: any;
  roleOptions: { label: string; value: any }[] = [];

  @ViewChild('userPrivilegesSection') userPrivilegesSection?: ElementRef<HTMLElement>;

  scrollToPrivileges(): void {
    this.userPrivilegesSection?.nativeElement?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  featureCatalog: any[] = [...DEFAULT_PRIVILEGE_FEATURES];
  privilegeRows: PrivilegeRow[] = [];
  privilegeGroups: { name: string; items: PrivilegeRow[] }[] = [];
  loadingPrivileges = false;

  get isAdminOrSuperAdmin(): boolean {
    const role = (this.authState.role() || this.authState.user()?.role || '')
      .toUpperCase()
      .replace(/[\s_-]+/g, '');
    return role === 'ADMIN' || role === 'SUPERADMIN';
  }

  get selectedRoleName(): string {
    const rid = this.form?.get('role_id')?.value;
    if (!rid) return '';
    const match = this.roleOptions.find((r) => String(r.value) === String(rid));
    return (match?.label || '').toUpperCase();
  }

  get isPrivilegeRequired(): boolean {
    const normalizedRole = this.selectedRoleName.replace(/[\s_-]+/g, '');
    return (
      this.isAdminOrSuperAdmin &&
      normalizedRole !== 'SUPERADMIN' &&
      normalizedRole !== 'ADMIN'
    );
  }

  get hasSelectedPrivileges(): boolean {
    return this.privilegeRows.some(
      (r) => r.can_view || r.can_add || r.can_edit || r.can_delete,
    );
  }

  get isPrivilegeMissing(): boolean {
    return (
      this.isPrivilegeRequired &&
      !this.loadingPrivileges &&
      !this.hasSelectedPrivileges
    );
  }

  get existingSuperAdmin(): any {
    return (this.users || []).find(
      (u) => String(u?.role_name || '').toUpperCase() === 'SUPER_ADMIN',
    );
  }

  get canSelectSuperAdminRole(): boolean {
    const existing = this.existingSuperAdmin;
    if (!existing) return true;
    return (
      this.editMode &&
      this.editId !== null &&
      Number(existing.id) === Number(this.editId)
    );
  }

  // =========================
  // CONSTRUCTOR
  // =========================
  constructor(
    private fb: FormBuilder,
    private userService: MasterService,
    public authState: AuthStateService,
    private notification: SnackbarService,
    private cdr: ChangeDetectorRef
  ) {}

  // =========================
  // INIT
  // =========================
  ngOnInit(): void {

    this.loggedUser = this.authState.role();

    this.buildForm();
    this.updatePasswordValidator();
    this.loadRoles();   // ONLY ONCE
    this.loadUsers();   // ONLY ONCE

    this.buildBlankPrivileges();
    if (this.isAdminOrSuperAdmin) {
      this.loadFeatureCatalog();
      this.form.get('role_id')?.valueChanges
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          this.cdr.markForCheck();
        });
    }
  }

  // =========================
  // FORM
  // =========================
  private buildForm(): void {
     const group: any = {};

    this.fields.forEach(field => {
      const validators = [];

      if (field.required) validators.push(Validators.required);
      if (field.pattern) validators.push(Validators.pattern(field.pattern));
      if (field.type === 'email') validators.push(Validators.email);

      group[field.name] = ['', validators];
    });

    this.form = this.fb.group(group);
  }

  // =========================
  // LOAD USERS (MEMORY SAFE)
  // =========================
  loadUsers(): void {
    this.userService.getUsers()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res: any) => {
        this.users = res || [];
        this.updateFields();
        this.cdr.markForCheck();
      });
  }

  // =========================
  // LOAD ROLES (NO MUTATION BUG)
  // =========================
  loadRoles(): void {
    this.userService.getRoles()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((roles: any[]) => {
        this.roleOptions = roles.map(role => ({
          label: role.role_name,
          value: role.id
        }));

        this.updateFields();
      });
  }

  // Update visible fields and password requirement based on mode and role
  private updateFields(): void {
    const canChangePassword = !this.editMode || this.isAdminOrSuperAdmin;

    this.fields = USER_FIELDS
      .filter(field => {
        if (field.name === 'password') {
          return canChangePassword;
        }
        return true;
      })
      .map(field => {
        if (field.name === 'role_id') {
          const allowSuperAdmin = this.canSelectSuperAdminRole;
          const mappedOptions = this.roleOptions.map((opt) => {
            const isSuper = String(opt.label || '').toUpperCase() === 'SUPER_ADMIN';
            if (isSuper && !allowSuperAdmin) {
              return {
                ...opt,
                label: `${opt.label} (Already exists)`,
                disabled: true,
              };
            }
            return { ...opt, disabled: false };
          });
          if (!allowSuperAdmin && this.selectedRoleName === 'SUPER_ADMIN') {
            this.form?.patchValue({ role_id: '' }, { emitEvent: false });
          }
          return { ...field, options: mappedOptions };
        }
        if (field.name === 'password') {
          if (this.editMode) {
            return {
              ...field,
              required: false,
              label: 'New Password',
              placeholder: 'Enter new password to change'
            };
          } else {
            return {
              ...field,
              required: true,
              label: 'Password',
              placeholder: 'Enter password'
            };
          }
        }
        return field;
      });

    this.updatePasswordValidator();
    this.cdr.markForCheck();
  }

  // =========================
  // SAVE (SAFE GUARD)
  // =========================
  save(data: any): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.selectedRoleName === 'SUPER_ADMIN' && !this.canSelectSuperAdminRole) {
      this.notification.error(
        'Only one Super Admin is allowed. Delete the existing Super Admin before creating another.',
      );
      return;
    }
    if (this.isPrivilegeMissing) {
      this.notification.error('Please select at least one privilege for this user');
      this.scrollToPrivileges();
      return;
    }
    if (this.loading) return; 
    this.loading = true;

    const payload = { ...data };
    // In edit mode: if password was left blank, do not send it so existing password is kept
    if (this.editMode && (!payload.password || !payload.password.trim())) {
      delete payload.password;
    }

    if (this.isAdminOrSuperAdmin && this.selectedRoleName !== 'SUPER_ADMIN' && this.privilegeRows.length) {
      payload.privileges = this.privilegeRows.map((f) => ({
        feature_key: f.key,
        can_view: f.can_view,
        can_add: f.can_add,
        can_edit: f.can_edit,
        can_delete: f.can_delete,
      }));
    }

    const request$ =
      this.editMode && this.editId
        ? this.userService.updateUser(this.editId, payload)
        : this.userService.createUser(payload);

    request$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res: any) => {
          if (this.editMode && this.editId === this.authState.user()?.id && res?.privileges) {
            this.authState.updatePrivileges(res.privileges);
          }
          this.afterSave();
        },
        error: () => {
          this.loading = false;
          this.cdr.markForCheck();
        }
      });
  }

  // =========================
  // AFTER SAVE
  // =========================
  private afterSave(): void {

    this.loading = false;

    this.reset();

    this.loadUsers();

    this.cdr.markForCheck();
  }

  // =========================
  // EDIT USER
  // =========================
  editUser(row: any): void {

    this.editMode = true;
    this.editId = row.id;

    this.form.patchValue({
      username: row.username,
      email: row.email,
      mobile_number: row.mobile_number,
      role_id: row.role_id,
      password: row.password || ''
    });

    this.updateFields();

    if (this.isAdminOrSuperAdmin && row?.id) {
      this.loadPrivilegesForUser(row.id);
    }
  }

  // =========================
  // DELETE / STATUS TOGGLE
  // =========================
  deleteUser(id:number): void {
    this.userService.deleteUser(id )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.loadUsers();
      });
  }

  // =========================
  // RESET (CLEAN - NO SIDE EFFECTS)
  // =========================
  reset(): void {

    this.editMode = false;
    this.editId = null;

    this.form.reset();
    this.updateFields();
    this.buildBlankPrivileges();
    this.cdr.markForCheck();
  }

  // =========================
  // USER PRIVILEGES MATRIX
  // =========================
  private loadFeatureCatalog(): void {
    this.userService.getPrivilegeFeatures()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res: any) => {
          this.featureCatalog = res?.features || [];
          if (!this.editMode) {
            this.buildBlankPrivileges();
          }
          this.cdr.markForCheck();
        },
        error: () => {},
      });
  }

  private loadPrivilegesForUser(userId: number): void {
    this.loadingPrivileges = true;
    this.cdr.markForCheck();
    this.userService.getUserPrivileges(userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res: any) => {
          this.privilegeRows = (res?.features || []).map((f: any) => ({
            key: f.key,
            label: f.label,
            group: f.group,
            actions: f.actions || ['view'],
            can_view: Boolean(f.can_view),
            can_add: Boolean(f.can_add),
            can_edit: Boolean(f.can_edit),
            can_delete: Boolean(f.can_delete),
          }));
          this.rebuildPrivilegeGroups();
          this.loadingPrivileges = false;
          this.cdr.markForCheck();
        },
        error: () => {
          this.loadingPrivileges = false;
          this.cdr.markForCheck();
        },
      });
  }

  private buildBlankPrivileges(): void {
    this.privilegeRows = (this.featureCatalog || []).map((f: any) => ({
      key: f.key,
      label: f.label,
      group: f.group,
      actions: f.actions || ['view'],
      can_view: false,
      can_add: false,
      can_edit: false,
      can_delete: false,
    }));
    this.rebuildPrivilegeGroups();
  }

  private rebuildPrivilegeGroups(): void {
    const order = ['Dashboard', 'Masters', 'Transactions', 'Reports'];
    const map = new Map<string, PrivilegeRow[]>();
    for (const row of this.privilegeRows) {
      if (!map.has(row.group)) map.set(row.group, []);
      map.get(row.group)!.push(row);
    }
    this.privilegeGroups = Array.from(map.entries())
      .sort((a, b) => {
        const ia = order.indexOf(a[0]);
        const ib = order.indexOf(b[0]);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      })
      .map(([name, items]) => ({ name, items }));
  }

  supportsPrivilegeAction(row: PrivilegeRow, action: 'view' | 'add' | 'edit' | 'delete'): boolean {
    return row.actions.includes(action);
  }

  onPrivilegeViewToggle(row: PrivilegeRow): void {
    if (!row.can_view) {
      row.can_add = false;
      row.can_edit = false;
      row.can_delete = false;
    }
  }

  onPrivilegeActionToggle(row: PrivilegeRow, action: 'add' | 'edit' | 'delete'): void {
    const enabled =
      (action === 'add' && row.can_add) ||
      (action === 'edit' && row.can_edit) ||
      (action === 'delete' && row.can_delete);
    if (enabled) {
      row.can_view = true;
    }
  }

  isPrivilegeRowAllChecked(row: PrivilegeRow): boolean {
    return row.actions.every((a) => {
      if (a === 'view') return row.can_view;
      if (a === 'add') return row.can_add;
      if (a === 'edit') return row.can_edit;
      if (a === 'delete') return row.can_delete;
      return true;
    });
  }

  togglePrivilegeRowAll(row: PrivilegeRow, checked: boolean): void {
    row.can_view = checked && this.supportsPrivilegeAction(row, 'view');
    row.can_add = checked && this.supportsPrivilegeAction(row, 'add');
    row.can_edit = checked && this.supportsPrivilegeAction(row, 'edit');
    row.can_delete = checked && this.supportsPrivilegeAction(row, 'delete');
  }

  grantAllPrivileges(): void {
    this.privilegeRows.forEach((row) => this.togglePrivilegeRowAll(row, true));
  }

  viewOnlyAllPrivileges(): void {
    this.privilegeRows.forEach((row) => {
      row.can_view = this.supportsPrivilegeAction(row, 'view');
      row.can_add = false;
      row.can_edit = false;
      row.can_delete = false;
    });
  }

  clearAllPrivileges(): void {
    this.privilegeRows.forEach((row) => this.togglePrivilegeRowAll(row, false));
  }

  savePrivilegesOnly(): void {
    if (!this.editId || this.loading || this.selectedRoleName === 'SUPER_ADMIN') return;
    if (this.isPrivilegeMissing) {
      this.notification.error('Please select at least one privilege');
      this.scrollToPrivileges();
      return;
    }
    this.loading = true;
    const payload = this.privilegeRows.map((f) => ({
      feature_key: f.key,
      can_view: f.can_view,
      can_add: f.can_add,
      can_edit: f.can_edit,
      can_delete: f.can_delete,
    }));

    this.userService
      .saveUserPrivileges(this.editId, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res: any) => {
          this.loading = false;
          if (this.editId === this.authState.user()?.id && res?.privileges) {
            this.authState.updatePrivileges(res.privileges);
          }
          this.cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this.cdr.markForCheck();
        },
      });
  }

  private updatePasswordValidator(): void {
    const passwordControl = this.form.get('password');
    if (!passwordControl) return;

    if (this.editMode) {
      // UPDATE → NOT REQUIRED
      passwordControl.clearValidators();
    } else {
      // CREATE → REQUIRED
      passwordControl.setValidators([Validators.required]);
    }
    passwordControl.updateValueAndValidity();
  }
}
