import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService } from '../services/auth/auth-state.service';
import { SnackbarService } from '../services/ui/snackbar.service';

const FALLBACK_ROUTES: { route: string; privilegeKey: string }[] = [
  { route: '/dashboard', privilegeKey: 'dashboard' },
  { route: '/transaction/sales', privilegeKey: 'txn_sales' },
  { route: '/transaction/quicksales', privilegeKey: 'txn_quick_sales' },
  { route: '/transaction/sales-list', privilegeKey: 'txn_sales_list' },
  { route: '/transaction/purchase', privilegeKey: 'txn_purchase' },
  { route: '/transaction/opening-stock', privilegeKey: 'txn_opening' },
  { route: '/transaction/direct-entry', privilegeKey: 'txn_direct_entry' },
  { route: '/transaction/damage-list', privilegeKey: 'txn_damage' },
  { route: '/master/productmaster', privilegeKey: 'master_product' },
  { route: '/master/supplier', privilegeKey: 'master_supplier' },
  { route: '/master/category', privilegeKey: 'master_category' },
  { route: '/report/sales', privilegeKey: 'report_sales' },
  { route: '/report/purchase', privilegeKey: 'report_purchase' },
];

export const roleGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthStateService);
  const router = inject(Router);
  const snackbar = inject(SnackbarService);

  if (!auth.isLoggedIn()) {
    return router.createUrlTree(['/login']);
  }

  const allowedRoles = route.data?.['roles'] as string[] | undefined;
  const privilegeKey = route.data?.['privilege'] as string | undefined;
  const privilegeKeys = route.data?.['privileges'] as string[] | undefined;
  const currentRole = auth.role() || '';

  if (allowedRoles?.length) {
    const roleAllowed =
      currentRole === 'SUPER_ADMIN' || allowedRoles.includes(currentRole);
    if (!roleAllowed) {
      snackbar.error('Access denied: Admin or SuperAdmin privilege required.');
      return redirectFallback(auth, router, state.url);
    }
  }

  if (privilegeKeys?.length) {
    const anyAllowed = privilegeKeys.some((k) => auth.hasPrivilege(k, 'view'));
    if (!anyAllowed) {
      if (state.url !== '/dashboard') {
        snackbar.error('You do not have permission to access this page.');
      }
      return redirectFallback(auth, router, state.url);
    }
  } else if (privilegeKey && !auth.hasPrivilege(privilegeKey, 'view')) {
    if (state.url !== '/dashboard') {
      snackbar.error('You do not have permission to access this page.');
    }
    return redirectFallback(auth, router, state.url);
  }

  return true;
};

function redirectFallback(auth: AuthStateService, router: Router, currentUrl: string) {
  const match = FALLBACK_ROUTES.find(
    (item) => item.route !== currentUrl && auth.hasPrivilege(item.privilegeKey, 'view')
  );
  return router.createUrlTree([match ? match.route : '/change-password']);
}
