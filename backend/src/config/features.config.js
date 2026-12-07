const FEATURES = [
  // Dashboard
  { key: 'dashboard', label: 'Dashboard', group: 'Dashboard', actions: ['view'] },

  // Masters
  { key: 'master_supplier', label: 'Supplier Details', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_category', label: 'Category Master', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_product', label: 'Product Master', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_book', label: 'Author / Publisher Master', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_user', label: 'User Management', group: 'Masters', actions: ['view', 'add', 'edit', 'delete'] },
  { key: 'master_settings', label: 'Settings', group: 'Masters', actions: ['view', 'edit'] },

  // Transactions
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

  // Reports
  { key: 'report_sales', label: 'Sales Report', group: 'Reports', actions: ['view'] },
  { key: 'report_sales_bill', label: 'Sales Bill Register', group: 'Reports', actions: ['view'] },
  { key: 'report_item_sales', label: 'Item-Wise Sales Report', group: 'Reports', actions: ['view'] },
  { key: 'report_user_sales', label: 'Userwise Report', group: 'Reports', actions: ['view'] },
  { key: 'report_purchase', label: 'Purchase Report', group: 'Reports', actions: ['view'] },
  { key: 'report_purchase_bill', label: 'Purchase Bill Register', group: 'Reports', actions: ['view'] },
  { key: 'report_purchase_return', label: 'Purchase Return Report', group: 'Reports', actions: ['view'] },
];

const FEATURE_MAP = FEATURES.reduce((acc, f) => {
  acc[f.key] = f;
  return acc;
}, {});

module.exports = { FEATURES, FEATURE_MAP };
