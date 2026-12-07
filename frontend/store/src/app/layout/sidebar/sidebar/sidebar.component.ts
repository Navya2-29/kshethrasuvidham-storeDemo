import { LayoutStateService } from './../../service/layout-state.service';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterModule } from '@angular/router';
import { SettingstoreService } from '../../../core/services/setting/settingstore.service';
import { SettingService } from '../../../core/services/setting/setting.service';
import { StoreContextService } from '../../../core/services/store-context/store-context.service';
import { AuthStateService } from '../../../core/services/auth/auth-state.service';
export interface MenuItem {
  label: string;
  icon?: string;
  route?: string;
  children?: MenuItem[];
  bookstoreOnly?: boolean;
  multiDepartmentOnly?: boolean;
  privilegeKey?: string;
  privilegeKeys?: string[];
  adminOnly?: boolean;
}

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
})
export class SidebarComponent {
  openMenu = signal<string | null>(null);
  openSubMenu = signal<string | null>(null);
  settingsStore = inject(SettingstoreService);
  settings$ = this.settingsStore.settings$;
  private destroyRef = inject(DestroyRef);
  isBookstore = signal(false);
  storeContext = inject(StoreContextService);
  authState = inject(AuthStateService);
  menuItems: MenuItem[] = [
    { label: 'Dashboard', icon: 'remixicon-home-8-line', route: '/dashboard', privilegeKey: 'dashboard' },
    {
      label: 'Masters',
      icon: 'remixicon-contacts-line',
      children: [
        { label: 'Supplier Details', route: '/master/supplier', privilegeKey: 'master_supplier' },
        // { label: 'Department Master', route: '/master/department' },
        { label: 'Category Master', route: '/master/category', privilegeKey: 'master_category' },
        { label: 'Product Master', route: '/master/productmaster', privilegeKey: 'master_product' },
        { label: 'Author / Publisher Master', route: '/master/book', bookstoreOnly: true, privilegeKey: 'master_book' },
        { label: 'User Management', route: '/master/user', privilegeKey: 'master_user' },
        { label: 'Settings', route: '/master/settings', privilegeKey: 'master_settings' },
      ],
    },
    {
      label: 'Transactions',
      icon: 'remixicon-contacts-line',
      children: [
        { label: 'Opening', route: '/transaction/opening-stock', privilegeKey: 'txn_opening' },
        { label: 'Direct-entry', route: '/transaction/direct-entry', privilegeKey: 'txn_direct_entry' },
        // { label: 'Order', route: '/transaction/order' },
        { label: 'Purchase', route: '/transaction/purchase', privilegeKey: 'txn_purchase' },
        { label: 'Purchase List', route: '/transaction/purchase-list', privilegeKey: 'txn_purchase' },
        { label: 'Purchase Return List', route: '/transaction/purchase-return-list', privilegeKey: 'txn_purchase_return' },
        { label: 'Damage List', route: '/transaction/damage-list', privilegeKey: 'txn_damage' },
        { label: 'Stock Transfer', route: '/transaction/stock-transfer', multiDepartmentOnly: true, privilegeKey: 'txn_stock_transfer' },
        { label: 'Quick Sales', route: '/transaction/quicksales', privilegeKey: 'txn_quick_sales' },
        { label: 'Sales List', route: '/transaction/sales-list', privilegeKey: 'txn_sales_list' },
        { label: 'Cancelled Bills', route: '/transaction/cancelled-sales-list', privilegeKey: 'txn_cancelled_sales' },
        { label: 'Sales', route: '/transaction/sales', privilegeKey: 'txn_sales' },
      ],
    },
    {
      label: 'Reports',
      icon: 'remixicon-file-chart-line',
      children: [
        { label: 'Sales Report', route: '/report/sales', privilegeKey: 'report_sales' },
        { label: 'Sales Bill Register', route: '/report/sales-bill-report', privilegeKey: 'report_sales_bill' },
        { label: 'Item-Wise Sales Report', route: '/report/item-wise-sales', privilegeKey: 'report_item_sales' },
        { label: 'Userwise Report', route: '/report/user-wise-sales', privilegeKeys: ['report_user_sales', 'report_item_sales', 'report_sales'] },
        { label: 'Purchase Report', route: '/report/purchase', privilegeKey: 'report_purchase' },
        { label: 'Purchase Bill Register', route: '/report/purchase-bill-report', privilegeKey: 'report_purchase_bill' },
        { label: 'Purchase Return Report', route: '/report/purchase-return', privilegeKey: 'report_purchase_return' },
        // { label: 'Product-Wise Purchase Report', route: '/report/purchase/product-wise' },
        // { label: 'Stock Report', route: '/report/stock' },
        // { label: 'Stock Transfer Report', route: '/report/stock-transfer', multiDepartmentOnly: true },
      ],
    },
  ];

  canShowItem(item: MenuItem): boolean {
    if (item.bookstoreOnly && !this.isBookstore()) return false;
    if (item.multiDepartmentOnly && !this.storeContext.isMultiDepartment()) return false;
    if (item.adminOnly && !this.authState.isAdminOrSuperAdmin()) return false;
    if (item.privilegeKeys?.length) {
      return item.privilegeKeys.some((k) => this.authState.hasPrivilege(k, 'view'));
    }
    if (item.privilegeKey && !this.authState.hasPrivilege(item.privilegeKey, 'view')) return false;
    return true;
  }

  canShowMenu(item: MenuItem): boolean {
    if (!item.children) {
      return this.canShowItem(item);
    }
    return item.children.some((child) => this.canShowItem(child));
  }

  constructor(
    public sidebarService: LayoutStateService,
    private setting: SettingService,
  ) {
    effect(
      () => {
        const sidebarOpen = this.sidebarService.isOpen();
        if (!sidebarOpen) {
          this.openMenu.set(null);
          this.openSubMenu.set(null);
        }
      },
      { allowSignalWrites: true },
    );

    this.settings$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((settings) => this.isBookstore.set(!!settings?.is_bookstore));
  }

  toggleMenu(menu: string) {
    if (!this.sidebarService.isOpen()) {
      this.sidebarService.open();
      this.openMenu.set(menu);
      this.openSubMenu.set(null);
      return;
    }
    const isOpening = this.openMenu() !== menu;
    this.openMenu.set(isOpening ? menu : null);
    if (isOpening) {
      this.openSubMenu.set(null);
    }
  }

  toggleSubMenu(menu: string) {
    if (!this.sidebarService.isOpen()) {
      this.sidebarService.open();
      this.openSubMenu.set(menu);
      return;
    }
    const isOpening = this.openSubMenu() !== menu;
    this.openSubMenu.set(isOpening ? menu : null);
  }

  getImageUrl(path: string) {
    return this.setting.getLogoUrl(path);
  }
}
