import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import * as XLSX from 'xlsx';
import { MasterService } from '../../../core/services/masters/master.service';
import { SettingstoreService } from '../../../core/services/setting/settingstore.service';
import { SettingService } from '../../../core/services/setting/setting.service';
import { AuthStateService } from '../../../core/services/auth/auth-state.service';
import { SnackbarService } from '../../../core/services/ui/snackbar.service';
import {
  getDisplayPaymentMode,
  getModeAmountFromRecord,
  parsePaymentEntries,
} from '../../../core/utils/payment.util';
import { getTodayDateString } from '../../../core/utils/date.util';

export interface UserProductSummaryRow {
  productName: string;
  totalQty: number;
  cashTotal: number;
  upiTotal: number;
  totalAmount: number;
}

export interface UserSalesGroup {
  username: string;
  rows: UserProductSummaryRow[];
  totalQty: number;
  cashTotal: number;
  upiTotal: number;
  totalAmount: number;
}

@Component({
  selector: 'app-userwise-sales-report',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './userwise-sales-report.component.html',
  styleUrl: './userwise-sales-report.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserwiseSalesReportComponent implements OnInit, OnDestroy {
  loading = false;

  // Filters (default to current date)
  fromDate: string = getTodayDateString();
  toDate: string = getTodayDateString();
  selectedUser: string = '';
  selectedProduct: string = '';

  userList: string[] = [];
  productList: string[] = [];

  private rawRows: any[] = [];
  userGroups: UserSalesGroup[] = [];
  storeSettings: any = null;

  private destroy$ = new Subject<void>();

  constructor(
    private masterService: MasterService,
    private settingStore: SettingstoreService,
    private settingService: SettingService,
    private authState: AuthStateService,
    private notification: SnackbarService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.loadSettings();
    this.loadUsers();
    this.loadProducts();
    this.loadReport();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private round2(value: number): number {
    return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
  }

  private loadSettings(): void {
    this.settingStore.settings$
      .pipe(takeUntil(this.destroy$))
      .subscribe((res) => {
        if (res) {
          this.applySettings(res);
        }
      });

    const snapshot = this.settingStore.getSettingsSnapshot();
    if (snapshot) {
      this.applySettings(snapshot);
    } else {
      this.settingService.getSettings().subscribe({
        next: (res) => this.applySettings(res),
        error: () => {},
      });
    }
  }

  private applySettings(res: any): void {
    if (!res) return;
    this.storeSettings = {
      ...res,
      logo: res.logo ? this.settingService.getLogoUrl(res.logo) : '',
    };
    this.cdr.markForCheck();
  }

  getStoreName(): string {
    return (
      this.storeSettings?.client_name ||
      this.storeSettings?.company_name ||
      this.storeSettings?.store_name ||
      this.storeSettings?.app_title ||
      this.storeSettings?.name ||
      'STORE MANAGEMENT SYSTEM'
    );
  }

  getCurrentUsername(): string {
    const u = this.authState.user();
    if (u?.username) return u.username;
    if (u?.name) return u.name;
    try {
      const raw = localStorage.getItem('user');
      if (raw) {
        const parsed = JSON.parse(raw);
        return parsed?.username || parsed?.name || '';
      }
    } catch {}
    return '';
  }

  private loadUsers(): void {
    const set = new Set<string>();
    const cur = this.getCurrentUsername();
    if (cur) set.add(cur);

    this.masterService
      .getUsers()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          const list = Array.isArray(res) ? res : res?.data || [];
          list.forEach((u: any) => {
            const name = u.username || u.name;
            if (name) set.add(String(name).trim());
          });
          this.userList = Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
          this.cdr.markForCheck();
        },
        error: () => {
          this.extractDropdownOptions();
        },
      });
  }

  private loadProducts(): void {
    this.masterService
      .getProducts()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (prods: any[]) => {
          if (Array.isArray(prods)) {
            const set = new Set<string>(this.productList);
            prods.forEach((p) => {
              if (p.product_name) set.add(String(p.product_name).trim());
            });
            this.productList = Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
            this.cdr.markForCheck();
          }
        },
        error: () => {},
      });
  }

  loadReport(): void {
    this.loading = true;
    this.cdr.markForCheck();

    this.masterService
      .getUserWiseSalesReport({
        from_date: this.fromDate,
        to_date: this.toDate,
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          const serverRows = Array.isArray(res) ? res : res?.data || [];
          this.rawRows = this.mergeWithLocalBackup(serverRows);
          this.extractDropdownOptions();
          this.applyFilter();
          this.loading = false;
          this.cdr.markForCheck();
        },
        error: (err) => {
          console.warn('API getUserWiseSalesReport error, loading local backup:', err);
          this.rawRows = this.mergeWithLocalBackup([]);
          this.extractDropdownOptions();
          this.applyFilter();
          this.loading = false;
          this.cdr.markForCheck();
        },
      });
  }

  fetchReport(): void {
    this.loadReport();
  }

  resetFilter(): void {
    this.fromDate = getTodayDateString();
    this.toDate = getTodayDateString();
    this.selectedUser = '';
    this.selectedProduct = '';
    this.loadReport();
  }

  private extractDropdownOptions(): void {
    const userSet = new Set<string>(this.userList);
    const prodSet = new Set<string>(this.productList);
    const cur = this.getCurrentUsername();
    if (cur) userSet.add(cur);

    (this.rawRows || []).forEach((r) => {
      const uname = r.username || r.cashier_name || r.user_name;
      if (uname && typeof uname === 'string') userSet.add(uname.trim());
      if (r.product_name && typeof r.product_name === 'string') prodSet.add(r.product_name.trim());
    });

    this.userList = Array.from(userSet).filter(Boolean).sort((a, b) => a.localeCompare(b));
    this.productList = Array.from(prodSet).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }

  private mergeWithLocalBackup(serverRows: any[]): any[] {
    try {
      const raw = localStorage.getItem('store_completed_sales_backup');
      const backupSales: any[] = raw ? JSON.parse(raw) : [];

      const seenInvoices = new Set<string>();
      const normalizedServer = (serverRows || []).map((r) => {
        if (r.invoice_no) {
          seenInvoices.add(String(r.invoice_no).toUpperCase());
        }
        return r;
      });

      const backupItemRows: any[] = [];
      const defaultUser = this.getCurrentUsername() || 'Counter';

      backupSales.forEach((sale) => {
        if (!sale || sale.status === 'CANCELLED') return;
        const inv = String(sale.invoice_no || '').toUpperCase();
        if (inv && seenInvoices.has(inv)) return;

        const uname = sale.cashier_name || sale.username || sale.user_name || defaultUser;
        const rDate = sale.receipt_date || sale.created_at || '';
        const pMode = getDisplayPaymentMode(sale);
        const items = Array.isArray(sale.items) ? sale.items : [];

        items.forEach((it: any) => {
          const qty = Number(it.qty ?? it.quantity ?? 1);
          const amt = Number(
            it.amount ?? (it.selling_price ? Number(it.selling_price) * qty : 0) ?? 0,
          );
          const split = this.computeItemModeAmounts(sale, pMode, amt);
          backupItemRows.push({
            invoice_no: sale.invoice_no,
            username: uname,
            product_id: it.product_id,
            product_name: it.product_name || 'Item',
            quantity: qty,
            total_amount: amt,
            cash_amount: split.cash,
            upi_amount: split.upi,
            payment_mode: pMode,
            payments: sale.payments,
            receipt_date: rDate,
          });
        });
      });

      return [...normalizedServer, ...backupItemRows];
    } catch {
      return serverRows || [];
    }
  }

  private computeItemModeAmounts(
    source: any,
    paymentMode: string,
    itemAmount: number,
  ): { cash: number; upi: number } {
    const amt = this.round2(itemAmount);
    const entries = parsePaymentEntries(source || paymentMode, amt);

    if (entries.length <= 1) {
      const singleMode = entries[0]?.payment_mode || paymentMode;
      const singleRec = {
        payment_mode: singleMode,
        payments: entries.length === 1 ? [{ payment_mode: singleMode, amount: amt }] : undefined,
        total_amount: amt,
      };
      return {
        cash: getModeAmountFromRecord(singleRec, 'CASH'),
        upi: getModeAmountFromRecord(singleRec, 'UPI'),
      };
    }

    const totalPaid = entries.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    if (totalPaid <= 0) {
      return { cash: 0, upi: 0 };
    }

    const allocate = (modeLabel: 'Cash' | 'UPI'): number => {
      const target = modeLabel.toLowerCase();
      const modeBillSum = entries
        .filter((e) => String(e.payment_mode || '').toLowerCase() === target)
        .reduce((sum, e) => sum + Number(e.amount || 0), 0);
      return this.round2(amt * (modeBillSum / totalPaid));
    };

    return {
      cash: allocate('Cash'),
      upi: allocate('UPI'),
    };
  }

  private matchesDateRange(dateVal: any): boolean {
    if (!this.fromDate && !this.toDate) return true;
    if (!dateVal) return false;

    let rowDateStr = '';
    if (typeof dateVal === 'string') {
      const isoMatch = dateVal.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoMatch) {
        rowDateStr = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
      } else {
        const ddmmyyyy = dateVal.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
        if (ddmmyyyy) {
          rowDateStr = `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
        } else {
          const d = new Date(dateVal);
          if (!isNaN(d.getTime())) {
            rowDateStr = d.toISOString().substring(0, 10);
          }
        }
      }
    } else if (dateVal instanceof Date && !isNaN(dateVal.getTime())) {
      rowDateStr = dateVal.toISOString().substring(0, 10);
    }

    if (!rowDateStr) return true;
    if (this.fromDate && rowDateStr < this.fromDate) return false;
    if (this.toDate && rowDateStr > this.toDate) return false;
    return true;
  }

  applyFilter(): void {
    const defaultUser = this.getCurrentUsername() || 'Counter';
    const userMap = new Map<
      string,
      {
        username: string;
        products: Map<string, UserProductSummaryRow>;
      }
    >();

    (this.rawRows || [])
      .filter((r) => r.status !== 'CANCELLED')
      .filter((r) => this.matchesDateRange(r.receipt_date || r.created_at))
      .forEach((r) => {
        const username = String(r.username || r.cashier_name || r.user_name || defaultUser).trim();
        const productName = String(r.product_name || 'Item').trim();

        if (this.selectedUser && username.toLowerCase() !== this.selectedUser.toLowerCase()) {
          return;
        }
        if (this.selectedProduct && productName.toLowerCase() !== this.selectedProduct.toLowerCase()) {
          return;
        }

        const qty = Number(r.quantity ?? r.qty ?? 0);
        const total = Number(r.total_amount ?? r.amount ?? 0);

        let cash = Number(r.cash_amount ?? NaN);
        let upi = Number(r.upi_amount ?? NaN);
        if (isNaN(cash) || isNaN(upi)) {
          const split = this.computeItemModeAmounts(r, getDisplayPaymentMode(r), total);
          cash = split.cash;
          upi = split.upi;
        }

        const uKey = username.toLowerCase();
        if (!userMap.has(uKey)) {
          userMap.set(uKey, {
            username,
            products: new Map<string, UserProductSummaryRow>(),
          });
        }
        const uBucket = userMap.get(uKey)!;
        const pKey = productName.toLowerCase();
        if (!uBucket.products.has(pKey)) {
          uBucket.products.set(pKey, {
            productName,
            totalQty: 0,
            cashTotal: 0,
            upiTotal: 0,
            totalAmount: 0,
          });
        }

        const prodRow = uBucket.products.get(pKey)!;
        prodRow.totalQty = this.round2(prodRow.totalQty + qty);
        prodRow.cashTotal = this.round2(prodRow.cashTotal + cash);
        prodRow.upiTotal = this.round2(prodRow.upiTotal + upi);
        prodRow.totalAmount = this.round2(prodRow.totalAmount + total);
      });

    this.userGroups = Array.from(userMap.values())
      .map((u) => {
        const rows = Array.from(u.products.values()).sort((a, b) =>
          a.productName.localeCompare(b.productName),
        );
        return {
          username: u.username,
          rows,
          totalQty: this.round2(rows.reduce((s, r) => s + r.totalQty, 0)),
          cashTotal: this.round2(rows.reduce((s, r) => s + r.cashTotal, 0)),
          upiTotal: this.round2(rows.reduce((s, r) => s + r.upiTotal, 0)),
          totalAmount: this.round2(rows.reduce((s, r) => s + r.totalAmount, 0)),
        };
      })
      .sort((a, b) => a.username.localeCompare(b.username));

    this.cdr.markForCheck();
  }

  get grandTotalQty(): number {
    return this.round2(this.userGroups.reduce((sum, g) => sum + g.totalQty, 0));
  }

  get grandTotalCash(): number {
    return this.round2(this.userGroups.reduce((sum, g) => sum + g.cashTotal, 0));
  }

  get grandTotalUpi(): number {
    return this.round2(this.userGroups.reduce((sum, g) => sum + g.upiTotal, 0));
  }

  get grandTotalAmount(): number {
    return this.round2(this.userGroups.reduce((sum, g) => sum + g.totalAmount, 0));
  }

  exportExcel(): void {
    if (!this.userGroups.length) {
      this.notification.warning('No data to export.');
      return;
    }

    const storeName = this.getStoreName();
    const dateRange =
      this.fromDate || this.toDate
        ? `${this.fromDate || 'Start'} to ${this.toDate || 'Present'}`
        : 'All Dates';

    const aoa: any[][] = [
      [storeName],
      [`Userwise Sales Report (${dateRange})`],
      [],
    ];

    this.userGroups.forEach((group) => {
      aoa.push([`User: ${group.username}`]);
      aoa.push([
        'Sl',
        'Product Name',
        'Total Sales Qty',
        'Cash Total (₹)',
        'UPI Total (₹)',
        'Total Amount (₹)',
      ]);

      group.rows.forEach((row, idx) => {
        aoa.push([
          idx + 1,
          row.productName,
          row.totalQty,
          row.cashTotal,
          row.upiTotal,
          row.totalAmount,
        ]);
      });

      aoa.push([
        '',
        `${group.username} Total`,
        group.totalQty,
        group.cashTotal,
        group.upiTotal,
        group.totalAmount,
      ]);
      aoa.push([]);
    });

    aoa.push([
      '',
      'GRAND TOTAL',
      this.grandTotalQty,
      this.grandTotalCash,
      this.grandTotalUpi,
      this.grandTotalAmount,
    ]);

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 8 },
      { wch: 30 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 18 },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Userwise Sales');
    const rangeStr =
      this.fromDate || this.toDate ? `_${this.fromDate}_to_${this.toDate}` : '_All';
    XLSX.writeFile(wb, `Userwise_Sales_Report${rangeStr}.xlsx`);
  }

  printReport(): void {
    const storeName = this.getStoreName();
    const storeAddress = this.storeSettings?.address || '';
    const storePhone = this.storeSettings?.phone || '';
    const dateRange =
      this.fromDate || this.toDate
        ? `${this.fromDate || 'Start'} to ${this.toDate || 'Present'}`
        : 'All Dates';
    const userLabel = this.selectedUser ? ` | User: ${this.selectedUser}` : '';
    const itemLabel = this.selectedProduct ? ` | Item: ${this.selectedProduct}` : '';

    const escapeHtml = (val: string) =>
      String(val || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const userSectionsHtml = this.userGroups
      .map(
        (group) => `
      <div class="user-section">
        <div class="user-heading">USER: ${escapeHtml(group.username)}</div>
        <table>
          <thead>
            <tr>
              <th rowspan="2" class="text-center" style="width: 48px;">Sl</th>
              <th rowspan="2">Product Name</th>
              <th rowspan="2" class="text-right" style="width: 120px;">Total Sales Qty</th>
              <th colspan="2" class="text-center">Payment Mode Total</th>
              <th rowspan="2" class="text-right" style="width: 130px;">Total Amount</th>
            </tr>
            <tr>
              <th class="text-right" style="width: 115px;">Cash Total (₹)</th>
              <th class="text-right" style="width: 115px;">UPI Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${group.rows
              .map(
                (r, idx) => `
              <tr>
                <td class="text-center">${idx + 1}</td>
                <td>${escapeHtml(r.productName)}</td>
                <td class="text-right font-bold">${r.totalQty}</td>
                <td class="text-right">₹${r.cashTotal.toFixed(2)}</td>
                <td class="text-right">₹${r.upiTotal.toFixed(2)}</td>
                <td class="text-right font-bold">₹${r.totalAmount.toFixed(2)}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr class="user-total-row">
              <td colspan="2">${escapeHtml(group.username)} Total</td>
              <td class="text-right">${group.totalQty}</td>
              <td class="text-right">₹${group.cashTotal.toFixed(2)}</td>
              <td class="text-right">₹${group.upiTotal.toFixed(2)}</td>
              <td class="text-right">₹${group.totalAmount.toFixed(2)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `,
      )
      .join('');

    const win = window.open('', '_blank', 'width=940,height=800');
    if (!win) return;

    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Userwise Sales Report - ${escapeHtml(storeName)}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; padding: 24px; color: #0f172a; font-size: 13px; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 18px; }
          .title { font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; }
          .address { font-size: 12px; color: #475569; margin-top: 3px; }
          .phone { font-size: 11px; color: #64748b; margin-top: 2px; }
          .subtitle { font-size: 14px; font-weight: 700; color: #2563eb; margin-top: 6px; text-transform: uppercase; letter-spacing: 0.6px; }
          .period { font-size: 12px; color: #475569; margin-top: 4px; }
          .user-section { margin-bottom: 20px; page-break-inside: avoid; }
          .user-heading { font-size: 14px; font-weight: 800; background: #eff6ff; color: #1e3a8a; border: 1px solid #bfdbfe; border-bottom: none; padding: 8px 12px; text-transform: uppercase; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #cbd5e1; padding: 7px 10px; font-size: 12px; }
          th { background: #f8fafc; font-weight: 700; text-align: left; }
          .text-right { text-align: right; }
          .text-center { text-align: center; }
          .font-bold { font-weight: 700; }
          .user-total-row td { background: #f1f5f9; font-weight: 700; border-top: 2px solid #64748b; }
          .grand-total-box { margin-top: 18px; border: 2px solid #0f172a; background: #f8fafc; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; }
          .grand-title { font-size: 14px; font-weight: 800; text-transform: uppercase; }
          .grand-metrics { display: flex; gap: 24px; font-size: 13px; }
          .grand-metric span { color: #475569; margin-right: 4px; font-weight: 600; }
          .grand-metric strong { color: #0f172a; font-size: 14px; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">${escapeHtml(storeName)}</div>
          ${storeAddress ? `<div class="address">${escapeHtml(storeAddress)}</div>` : ''}
          ${storePhone ? `<div class="phone">Phone: ${escapeHtml(storePhone)}</div>` : ''}
          <div class="subtitle">Userwise Sales Report</div>
          <div class="period">Period: ${escapeHtml(dateRange)}${escapeHtml(userLabel)}${escapeHtml(itemLabel)}</div>
        </div>

        ${userSectionsHtml || '<p>No user sales records found for the selected filters.</p>'}

        ${
          this.userGroups.length
            ? `
          <div class="grand-total-box">
            <div class="grand-title">Grand Total</div>
            <div class="grand-metrics">
              <div class="grand-metric"><span>Total Qty:</span><strong>${this.grandTotalQty}</strong></div>
              <div class="grand-metric"><span>Cash Total:</span><strong>₹${this.grandTotalCash.toFixed(2)}</strong></div>
              <div class="grand-metric"><span>UPI Total:</span><strong>₹${this.grandTotalUpi.toFixed(2)}</strong></div>
              <div class="grand-metric"><span>Total Amount:</span><strong>₹${this.grandTotalAmount.toFixed(2)}</strong></div>
            </div>
          </div>
        `
            : ''
        }

        <script>window.onload = function() { window.print(); };</script>
      </body>
      </html>
    `);
    win.document.close();
  }
}
