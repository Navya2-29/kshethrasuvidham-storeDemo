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
import { MasterService } from '../../../core/services/masters/master.service';
import { SettingstoreService } from '../../../core/services/setting/settingstore.service';
import { SettingService } from '../../../core/services/setting/setting.service';
import { AuthStateService } from '../../../core/services/auth/auth-state.service';
import { SnackbarService } from '../../../core/services/ui/snackbar.service';
import * as XLSX from 'xlsx';
import {
  getDisplayPaymentMode,
  getModeAmountFromRecord,
  matchesPaymentFilter,
  PaymentEntry,
} from '../../../core/utils/payment.util';
import { getTodayDateString } from '../../../core/utils/date.util';

export interface SalesReportRow {
  id?: number;
  invoice_no: string;
  username: string;
  product_name: string;
  receipt_date: string;
  payment_mode: string;
  payments?: PaymentEntry[];
  cash_amount: number;
  upi_amount: number;
  card_amount: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
}

@Component({
  selector: 'app-sales-report',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './sales-report.component.html',
  styleUrl: './sales-report.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SalesReportComponent implements OnInit, OnDestroy {
  loading = false;

  // Filters (default to current date, user can adjust or clear dates)
  fromDate: string = getTodayDateString();
  toDate: string = getTodayDateString();
  selectedUser: string = '';
  selectedPaymentMode: string = '';

  userList: string[] = [];

  private rawSales: any[] = [];
  salesData: SalesReportRow[] = [];
  storeSettings: any = null;

  private destroy$ = new Subject<void>();

  constructor(
    private masterService: MasterService,
    private settingStore: SettingstoreService,
    private settingService: SettingService,
    private authState: AuthStateService,
    private notification: SnackbarService,
    private cdr: ChangeDetectorRef,
  ) { }

  ngOnInit(): void {
    this.loadSettings();
    this.loadUsers();
    this.loadSales();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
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
        error: () => { },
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

  getStartOfMonthDate(): string {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}-01`;
  }

  getTodayDate(): string {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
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
    } catch { }
    return '';
  }

  loadUsers(): void {
    const set = new Set<string>();
    const cur = this.getCurrentUsername();
    if (cur) set.add(cur);

    this.masterService
      .getUsers()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          const list = Array.isArray(res) ? res : (res?.data || []);
          list.forEach((u: any) => {
            const name = u.username || u.name;
            if (name) set.add(String(name).trim());
          });
          this.userList = Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
          this.cdr.markForCheck();
        },
        error: () => {
          this.extractUsersFromSales();
        },
      });
  }

  private extractUsersFromSales(): void {
    const set = new Set<string>(this.userList);
    const cur = this.getCurrentUsername();
    if (cur) set.add(cur);

    (this.rawSales || []).forEach((s) => {
      const u = s.cashier_name || s.username || s.user_name || s.created_by_name;
      if (u && typeof u === 'string') set.add(u.trim());
    });

    this.userList = Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }

  loadSales(): void {
    this.loading = true;
    this.cdr.markForCheck();

    this.masterService
      .getSalesReport({ from_date: this.fromDate, to_date: this.toDate })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          const all = Array.isArray(res) ? res : (res?.data || []);
          this.rawSales = this.mergeWithLocalBackup(all || []);
          this.extractUsersFromSales();
          this.applyFilter();
          this.loading = false;
          this.cdr.markForCheck();
        },
        error: (err) => {
          console.warn('API getSalesReport error in SalesReport, loading local backup:', err);
          this.rawSales = this.mergeWithLocalBackup([]);
          this.extractUsersFromSales();
          this.applyFilter();
          this.loading = false;
          this.cdr.markForCheck();
        },
      });
  }

  fetchReport(): void {
    this.loadSales();
  }

  resetFilter(): void {
    this.fromDate = getTodayDateString();
    this.toDate = getTodayDateString();
    this.selectedUser = '';
    this.selectedPaymentMode = '';
    this.loadSales();
  }

  applyFilter(): void {
    const list = this.rawSales || [];
    const defaultUser = this.getCurrentUsername() || 'Counter';

    this.salesData = list
      .filter((s) => s.status !== 'CANCELLED')
      .filter((s) => this.matchesDateRange(s.receipt_date || s.created_at))
      .map((s) => {
        let prods = s.product_names;
        if (!prods && s.items && Array.isArray(s.items) && s.items.length > 0) {
          prods = s.items.map((it: any) => it.product_name).filter(Boolean).join(', ');
        }
        if (!prods && s.total_items) {
          prods = `${s.total_items} items`;
        }

        const username =
          s.cashier_name || s.username || s.user_name || s.created_by_name || defaultUser;

        return {
          id: s.id,
          invoice_no: s.invoice_no || '-',
          username: username,
          product_name: prods || 'General Sale',
          receipt_date: s.receipt_date || s.created_at || '',
          payment_mode: getDisplayPaymentMode(s),
          payments: s.payments,
          cash_amount: getModeAmountFromRecord(s, 'CASH'),
          upi_amount: getModeAmountFromRecord(s, 'UPI'),
          card_amount: getModeAmountFromRecord(s, 'CARD'),
          discount_amount: Number(s.discount_amount || 0),
          tax_amount: Number(s.tax_amount ?? s.gst_amount ?? 0),
          total_amount: Number(s.bill_amount ?? s.total_amount ?? 0),
        };
      })
      .filter((r) => {
        // Userwise filter
        if (this.selectedUser) {
          if (r.username.toLowerCase() !== this.selectedUser.toLowerCase()) {
            return false;
          }
        }
        // Payment wise filter
        if (this.selectedPaymentMode) {
          if (!matchesPaymentFilter(r, this.selectedPaymentMode)) {
            return false;
          }
        }
        return true;
      });

    this.cdr.markForCheck();
  }

  matchesPaymentMode(mode: string, selected: string): boolean {
    return matchesPaymentFilter(mode, selected);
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

  formatDateDisplay(dateVal: any): string {
    if (!dateVal) return '-';
    if (typeof dateVal === 'string') {
      const isoMatch = dateVal.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoMatch) {
        return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
      }
      const ddmmyyyy = dateVal.match(/^(\d{2})[/-](\d{2})[/-](\d{4})/);
      if (ddmmyyyy) {
        return `${ddmmyyyy[1]}-${ddmmyyyy[2]}-${ddmmyyyy[3]}`;
      }
    }
    const d = new Date(dateVal);
    if (!isNaN(d.getTime())) {
      const day = String(d.getDate()).padStart(2, '0');
      const mon = String(d.getMonth() + 1).padStart(2, '0');
      const yr = d.getFullYear();
      return `${day}-${mon}-${yr}`;
    }
    return String(dateVal);
  }

  private mergeWithLocalBackup(serverSales: any[]): any[] {
    try {
      const raw = localStorage.getItem('store_completed_sales_backup');
      const backup: any[] = raw ? JSON.parse(raw) : [];
      const map = new Map<string, any>();

      (serverSales || []).forEach((s) => {
        if (s.invoice_no) {
          const invKey = s.invoice_no.toUpperCase();
          const localMatch = backup.find(
            (b) => b.invoice_no?.toUpperCase() === invKey,
          );
          if (localMatch) {
            if (localMatch.items && localMatch.items.length > 0) {
              s.items = s.items && s.items.length > 0 ? s.items : localMatch.items;
            }
            if (localMatch.payments && localMatch.payments.length > 0 && (!s.payments || !s.payments.length)) {
              s.payments = localMatch.payments;
              s.payment_mode = localMatch.payment_mode || getDisplayPaymentMode(localMatch);
            }
            if (localMatch.status === 'CANCELLED') {
              s.status = 'CANCELLED';
            }
            if (!s.cashier_name && localMatch.cashier_name) {
              s.cashier_name = localMatch.cashier_name;
            }
          }
          map.set(invKey, s);
        }
      });

      backup.forEach((b) => {
        if (b.invoice_no && !map.has(b.invoice_no.toUpperCase())) {
          map.set(b.invoice_no.toUpperCase(), b);
        }
      });

      return Array.from(map.values()).sort((a, b) => {
        const dateA = new Date(a.receipt_date || a.created_at || 0).getTime();
        const dateB = new Date(b.receipt_date || b.created_at || 0).getTime();
        return dateB - dateA;
      });
    } catch {
      return serverSales || [];
    }
  }

  get totalCash(): number {
    return this.salesData.reduce((sum, r) => sum + Number(r.cash_amount || 0), 0);
  }

  get totalUpi(): number {
    return this.salesData.reduce((sum, r) => sum + Number(r.upi_amount || 0), 0);
  }

  get totalCard(): number {
    return this.salesData.reduce((sum, r) => sum + Number(r.card_amount || 0), 0);
  }

  get totalDiscount(): number {
    return this.salesData.reduce((sum, r) => sum + Number(r.discount_amount || 0), 0);
  }

  get totalTax(): number {
    return this.salesData.reduce((sum, r) => sum + Number(r.tax_amount || 0), 0);
  }

  get grandTotal(): number {
    return this.salesData.reduce((sum, r) => sum + Number(r.total_amount || 0), 0);
  }

  getPaymentLabel(mode: string): string {
    const m = (mode || '').toLowerCase();
    if (m === 'ca' || m === 'cash') return 'Cash';
    if (m === 'cd' || m === 'card') return 'Card';
    if (m === 'up' || m === 'upi') return 'UPI';
    if (m === 'ch' || m === 'cheque') return 'Cheque';
    return mode || 'Cash';
  }

  exportExcel(): void {
    if (!this.salesData.length) {
      this.notification.warning('No data to export.');
      return;
    }

    const rows = this.salesData.map((r, i) => ({
      'Sl No': i + 1,
      'Invoice Number': r.invoice_no,
      'Username': r.username,
      'Product Name': r.product_name,
      'Date': this.formatDateDisplay(r.receipt_date),
      'Cash (₹)': Number(r.cash_amount || 0),
      'UPI (₹)': Number(r.upi_amount || 0),
      'Card (₹)': Number(r.card_amount || 0),
      'Discount (₹)': Number(r.discount_amount || 0),
      'Tax / GST (₹)': Number(r.tax_amount || 0),
      'Total Amount (₹)': Number(r.total_amount || 0),
    }));

    rows.push({
      'Sl No': '' as any,
      'Invoice Number': '' as any,
      'Username': '' as any,
      'Product Name': 'Total',
      'Date': '' as any,
      'Cash (₹)': this.totalCash,
      'UPI (₹)': this.totalUpi,
      'Card (₹)': this.totalCard,
      'Discount (₹)': this.totalDiscount,
      'Tax / GST (₹)': this.totalTax,
      'Total Amount (₹)': this.grandTotal,
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sales Report');
    const rangeStr = (this.fromDate || this.toDate) ? `_${this.fromDate}_to_${this.toDate}` : '_All';
    XLSX.writeFile(wb, `Sales_Report${rangeStr}.xlsx`);
  }

  printReport(): void {
    const storeName = this.getStoreName();
    const storeAddress = this.storeSettings?.address || '';
    const storePhone = this.storeSettings?.phone || '';
    const dateRange = (this.fromDate || this.toDate) ? `${this.fromDate || 'Start'} to ${this.toDate || 'Present'}` : 'All Dates';
    const userLabel = this.selectedUser ? ` | User: ${this.selectedUser}` : '';
    const payLabel = this.selectedPaymentMode ? ` | Payment: ${this.getPaymentLabel(this.selectedPaymentMode)}` : '';

    const win = window.open('', '_blank', 'width=1020,height=800');
    if (!win) return;

    win.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Sales Report - ${storeName}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; padding: 24px; color: #1e293b; font-size: 12px; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
          .title { font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; color: #0f172a; }
          .address { font-size: 12px; color: #475569; margin-top: 3px; }
          .phone { font-size: 11px; color: #64748b; margin-top: 2px; }
          .subtitle { font-size: 14px; font-weight: 700; color: #2563eb; margin-top: 6px; text-transform: uppercase; letter-spacing: 0.5px; }
          .period { font-size: 12px; color: #64748b; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; margin-top: 14px; }
          th, td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 11px; }
          th { background: #f8fafc; font-weight: 700; text-align: left; }
          .pay-group-th { background: #eef2ff; text-align: center; }
          .text-right { text-align: right; }
          .text-center { text-align: center; }
          .total-row td { background: #f1f5f9; font-weight: bold; border-top: 2px solid #334155; }
          @media print { body { padding: 0; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">${storeName}</div>
          ${storeAddress ? `<div class="address">${storeAddress}</div>` : ''}
          ${storePhone ? `<div class="phone">Phone: ${storePhone}</div>` : ''}
          <div class="subtitle">Sales Report</div>
          <div class="period">Period: ${dateRange}${userLabel}${payLabel} | Total Records: ${this.salesData.length}</div>
        </div>

        <table>
          <thead>
            <tr>
              <th rowspan="2" class="text-center" style="width: 40px;">Sl No</th>
              <th rowspan="2">Invoice Number</th>
              <th rowspan="2">Username</th>
              <th rowspan="2">Product Name</th>
              <th rowspan="2">Date</th>
              <th colspan="3" class="pay-group-th">Payment Modes</th>
              <th rowspan="2" class="text-right">Discount (₹)</th>
              <th rowspan="2" class="text-right">Tax / GST (₹)</th>
              <th rowspan="2" class="text-right">Total Amount (₹)</th>
            </tr>
            <tr>
              <th class="text-right">Cash</th>
              <th class="text-right">UPI</th>
              <th class="text-right">Card</th>
            </tr>
          </thead>
          <tbody>
            ${this.salesData
        .map(
          (r, i) => `
              <tr>
                <td class="text-center">${i + 1}</td>
                <td><strong>${r.invoice_no}</strong></td>
                <td>${r.username}</td>
                <td>${r.product_name}</td>
                <td>${this.formatDateDisplay(r.receipt_date)}</td>
                <td class="text-right">₹${Number(r.cash_amount || 0).toFixed(2)}</td>
                <td class="text-right">₹${Number(r.upi_amount || 0).toFixed(2)}</td>
                <td class="text-right">₹${Number(r.card_amount || 0).toFixed(2)}</td>
                <td class="text-right">₹${Number(r.discount_amount || 0).toFixed(2)}</td>
                <td class="text-right">₹${Number(r.tax_amount || 0).toFixed(2)}</td>
                <td class="text-right font-bold">₹${Number(r.total_amount || 0).toFixed(2)}</td>
              </tr>
            `
        )
        .join('')}
          </tbody>
          <tfoot>
            <tr class="total-row">
              <td colspan="5" class="text-right">Total</td>
              <td class="text-right">₹${this.totalCash.toFixed(2)}</td>
              <td class="text-right">₹${this.totalUpi.toFixed(2)}</td>
              <td class="text-right">₹${this.totalCard.toFixed(2)}</td>
              <td class="text-right">₹${this.totalDiscount.toFixed(2)}</td>
              <td class="text-right">₹${this.totalTax.toFixed(2)}</td>
              <td class="text-right">₹${this.grandTotal.toFixed(2)}</td>
            </tr>
          </tfoot>
        </table>
        <script>window.onload = function() { window.print(); };</script>
      </body>
      </html>
    `);
    win.document.close();
  }
}
