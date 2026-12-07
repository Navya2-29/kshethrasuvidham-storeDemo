import { Routes } from '@angular/router';
import { roleGuard } from './core/guards/role.guard';

export const routes: Routes = [
  // LOGIN (NO LAYOUT)
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full',
  },

  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login/login.component').then(
        (m) => m.LoginComponent,
      ),
  },

  // MAIN APP (WITH LAYOUT)
  {
    path: '',
    loadComponent: () =>
      import('./layout/layout/layout/layout.component').then(
        (m) => m.LayoutComponent,
      ),

    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },

      // DASHBOARD
      {
        path: 'dashboard',
        canActivate: [roleGuard],
        data: { privilege: 'dashboard' },
        loadComponent: () =>
          import('./features/dashboard/dashboard/dashboard.component').then(
            (m) => m.DashboardComponent,
          ),
      },
      {
        path: 'change-password',
        canActivate: [roleGuard],
        loadComponent: () =>
          import('./features/auth/change-password/change-password.component').then(
            (m) => m.ChangePasswordComponent,
          ),
      },

      // MASTER
      {
        path: 'master/mater-layout',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./features/masters/master-layout/master-layout.component').then(
            (m) => m.MasterLayoutComponent,
          ),
      },
      {
        path: 'master/productmaster',
        canActivate: [roleGuard],
        data: { privilege: 'master_product' },
        loadComponent: () =>
          import('./features/masters/productmaster/productmaster.component').then(
            (m) => m.ProductmasterComponent,
          ),
      },
      {
        path: 'master/category',
        canActivate: [roleGuard],
        data: { privilege: 'master_category' },
        loadComponent: () =>
          import('./features/masters/categorymaster/categorymaster.component').then(
            (m) => m.CategorymasterComponent,
          ),
      },
      {
        path: 'master/department',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./features/masters/departmentmaster/departmentmaster.component').then(
            (m) => m.DepartmentmasterComponent,
          ),
      },
      {
        path: 'master/supplier',
        canActivate: [roleGuard],
        data: { privilege: 'master_supplier' },
        loadComponent: () =>
          import('./features/masters/suppliermaster/suppliermaster.component').then(
            (m) => m.SuppliermasterComponent,
          ),
      },
      {
        path: 'master/book',
        canActivate: [roleGuard],
        data: { privilege: 'master_book' },
        loadComponent: () =>
          import('./features/masters/bookmaster/bookmaster.component').then(
            (m) => m.BookmasterComponent,
          ),
      },
      {
        path: 'master/user',
        canActivate: [roleGuard],
        data: { privilege: 'master_user' },
        loadComponent: () =>
          import('./features/masters/user/user.component').then(
            (m) => m.UserComponent,
          ),
      },
      {
        path: 'master/privileges',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./features/masters/user-privileges/user-privileges.component').then(
            (m) => m.UserPrivilegesComponent,
          ),
      },
      {
        path: 'master/settings',
        canActivate: [roleGuard],
        data: { privilege: 'master_settings' },
        loadComponent: () =>
          import('./features/masters/settings/settings.component').then(
            (m) => m.SettingsComponent,
          ),
      },

      // TRANSACTIONS
      {
        path: 'transaction/stock-transfer',
        canActivate: [roleGuard],
        data: { privilege: 'txn_stock_transfer' },
        loadComponent: () =>
          import('./features/transactions/stock-transaction/stock-transfer/stock-transfer.component').then(
            (m) => m.StockTransferComponent,
          ),
      },
      {
        path: 'transaction/productitemdetails/:id',
        canActivate: [roleGuard],
        data: { privilege: 'master_product' },
        loadComponent: () =>
          import('./features/transactions/productitemdetails/productitemdetails.component').then(
            (m) => m.ProductitemdetailsComponent,
          ),
      },
      {
        path: 'transaction/stock-transfer/add',
        canActivate: [roleGuard],
        data: { privilege: 'txn_stock_transfer' },
        loadComponent: () =>
          import('./features/transactions/stock-transaction/add-stocktransaction/add-stocktransaction.component').then(
            (m) => m.AddStocktransactionComponent,
          ),
      },
      {
        path: 'transaction/opening-stock',
        canActivate: [roleGuard],
        data: { privilege: 'txn_opening' },
        loadComponent: () =>
          import('./features/transactions/opening-stock/opening-stock.component').then(
            (m) => m.OpeningStockComponent,
          ),
      },
      {
        path: 'transaction/direct-entry',
        canActivate: [roleGuard],
        data: { privilege: 'txn_direct_entry' },
        loadComponent: () =>
          import('./features/transactions/direct-entry/direct-entry.component').then(
            (m) => m.DirectEntryComponent,
          ),
      },
      {
        path: 'transaction/order',
        canActivate: [roleGuard],
        loadComponent: () =>
          import('./features/transactions/order/order.component').then(
            (m) => m.OrderComponent,
          ),
      },
      {
        path: 'transaction/purchase',
        canActivate: [roleGuard],
        data: { privilege: 'txn_purchase' },
        loadComponent: () =>
          import('./features/transactions/purchase/purchase.component').then(
            (m) => m.PurchaseComponent,
          ),
      },
      {
        path: 'transaction/purchase-list',
        canActivate: [roleGuard],
        data: { privilege: 'txn_purchase' },
        loadComponent: () =>
          import(
            './shared/components/purchase-list-dialog/purchase-list-dialog.component'
          ).then((m) => m.PurchaseListDialogComponent),
      },
      {
        path: 'transaction/purchase-return-list',
        canActivate: [roleGuard],
        data: { privilege: 'txn_purchase_return' },
        loadComponent: () =>
          import(
            './features/transactions/purchase-return-list/purchase-return-list.component'
          ).then((m) => m.PurchaseReturnListComponent),
      },
      {
        path: 'transaction/damage-list',
        canActivate: [roleGuard],
        data: { privilege: 'txn_damage' },
        loadComponent: () =>
          import(
            './features/transactions/damage-list/damage-list.component'
          ).then((m) => m.DamageListComponent),
      },
      {
        path: 'transaction/quicksales',
        canActivate: [roleGuard],
        data: { privilege: 'txn_quick_sales' },
        loadComponent: () =>
          import('./features/transactions/quick-sales/quick-sales.component').then(
            (m) => m.QuickSalesComponent,
          ),
      },
      {
        path: 'transaction/sales-list',
        canActivate: [roleGuard],
        data: { privilege: 'txn_sales_list' },
        loadComponent: () =>
          import('./features/transactions/sales-list/sales-list.component').then(
            (m) => m.SalesListComponent,
          ),
      },
      {
        path: 'transaction/cancelled-sales-list',
        canActivate: [roleGuard],
        data: { privilege: 'txn_cancelled_sales' },
        loadComponent: () =>
          import(
            './features/transactions/cancelled-sales-list/cancelled-sales-list.component'
          ).then((m) => m.CancelledSalesListComponent),
      },
      {
        path: 'transaction/quick-sales',
        redirectTo: 'transaction/quicksales',
        pathMatch: 'full',
      },
      {
        path: 'transaction/sales',
        canActivate: [roleGuard],
        data: { privilege: 'txn_sales' },
        loadComponent: () =>
          import('./features/transactions/sales/sales.component').then(
            (m) => m.SalesComponent,
          ),
      },

      // REPORTS
      {
        path: 'report/sales',
        canActivate: [roleGuard],
        data: { privilege: 'report_sales' },
        loadComponent: () =>
          import('./features/reports/sales-report/sales-report.component').then(
            (m) => m.SalesReportComponent
          ),
      },
      {
        path: 'report/sales-bill-report',
        canActivate: [roleGuard],
        data: { privilege: 'report_sales_bill' },
        loadComponent: () =>
          import('./features/reports/sales-bill-report/sales-bill-report.component').then(
            (m) => m.SalesBillReportComponent
          ),
      },
      {
        path: 'report/item-wise-sales',
        canActivate: [roleGuard],
        data: { privilege: 'report_item_sales' },
        loadComponent: () =>
          import('./features/reports/item-wise-sales-report/item-wise-sales-report.component').then(
            (m) => m.ItemWiseSalesReportComponent
          ),
      },
      {
        path: 'report/user-wise-sales',
        canActivate: [roleGuard],
        data: { privileges: ['report_user_sales', 'report_item_sales', 'report_sales'] },
        loadComponent: () =>
          import('./features/reports/userwise-sales-report/userwise-sales-report.component').then(
            (m) => m.UserwiseSalesReportComponent
          ),
      },
      {
        path: 'report/sales/item-wise',
        redirectTo: 'report/item-wise-sales',
        pathMatch: 'full',
      },
      {
        path: 'report/purchase',
        canActivate: [roleGuard],
        data: { privilege: 'report_purchase' },
        loadComponent: () =>
          import('./features/reports/purchase-report/purchase-report.component').then(
            (m) => m.PurchaseReportComponent
          ),
      },
      {
        path: 'report/purchase-bill-report',
        canActivate: [roleGuard],
        data: { privilege: 'report_purchase_bill' },
        loadComponent: () =>
          import('./features/reports/purchase-bill-report/purchase-bill-report.component').then(
            (m) => m.PurchaseBillReportComponent
          ),
      },
      {
        path: 'report/purchase-return',
        canActivate: [roleGuard],
        data: { privilege: 'report_purchase_return' },
        loadComponent: () =>
          import('./features/reports/purchase-return-report/purchase-return-report.component').then(
            (m) => m.PurchaseReturnReportComponent
          ),
      },
      {
        path: 'report/purchase/product-wise',
        canActivate: [roleGuard],
        data: { privilege: 'report_purchase' },
        loadComponent: () =>
          import('./features/reports/puchase-reports/product-wise/product-wise.component').then(
            (m) => m.ProductWiseComponent,
          ),
      },
      {
        path: 'report/purchase/supplier-wise',
        canActivate: [roleGuard],
        data: { privilege: 'report_purchase' },
        loadComponent: () =>
          import('./features/reports/puchase-reports/supplier-wise/supplier-wise.component').then(
            (m) => m.SupplierWiseComponent,
          ),
      },
      {
        path: 'report/stock',
        canActivate: [roleGuard],
        loadComponent: () =>
          import('./features/reports/stock-report/stock-report.component').then(
            (m) => m.StockReportComponent,
          ),
      },
      {
        path: 'report/stock-transfer',
        canActivate: [roleGuard],
        data: { privilege: 'txn_stock_transfer' },
        loadComponent: () =>
          import('./features/reports/stock-transfer/stock-transfer.component').then(
            (m) => m.StockTransferComponent,
          ),
      },
    ],
  },

  // WILDCARD
  { path: '**', redirectTo: 'login' },
];
