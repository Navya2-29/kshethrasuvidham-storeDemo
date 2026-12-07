import { Component, Input, OnInit } from '@angular/core';
import { SettingstoreService } from '../../../../core/services/setting/settingstore.service';
import { SettingService } from '../../../../core/services/setting/setting.service';
import { CommonModule } from '@angular/common';
import {
  formatCompactPaymentAmount,
  formatPaymentSummary,
  parsePaymentEntries,
  PaymentEntry,
} from '../../../../core/utils/payment.util';

@Component({
  selector: 'app-receipt-print',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './receipt-print.component.html',
  styleUrl: './receipt-print.component.css'
})
export class ReceiptPrintComponent implements OnInit {
  @Input() bill: any;
  @Input() isDuplicate = false;

  settings: any;

  constructor(
    private settingStore: SettingstoreService,
    private settingService: SettingService,
  ) { }

  ngOnInit(): void {
    this.settingStore.settings$.subscribe((res) => {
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
        error: (err) => console.warn('Could not load settings for receipt print', err),
      });
    }
  }

  private applySettings(res: any): void {
    if (!res) return;
    this.settings = {
      ...res,
      logo: res.logo ? this.settingService.getLogoUrl(res.logo) : '',
    };
  }

  get paymentList(): PaymentEntry[] {
    const rawMode = String(this.bill?.payment_mode || this.bill?.header?.payment_mode || '');
    if (this.bill?.status === 'CANCELLED' && rawMode.toUpperCase().startsWith('REFUND')) {
      return [];
    }
    const billAmt = Number(this.bill?.bill_amount ?? this.bill?.header?.bill_amount ?? 0);
    return parsePaymentEntries(this.bill, billAmt);
  }

  get paymentDisplayText(): string {
    const rawMode = String(this.bill?.payment_mode || this.bill?.header?.payment_mode || '');
    if (this.bill?.status === 'CANCELLED' && rawMode.toUpperCase().startsWith('REFUND')) {
      return rawMode;
    }
    const entries = this.paymentList;
    if (entries.length > 1) {
      return formatPaymentSummary(entries, rawMode || 'Cash');
    }
    return rawMode || entries[0]?.payment_mode || 'Cash';
  }

  formatAmt(value: number): string {
    return formatCompactPaymentAmount(value);
  }

  get isDuplicateReceipt(): boolean {
    return Boolean(this.isDuplicate || this.bill?.isDuplicate || this.bill?.is_duplicate);
  }

  get formattedDateTime(): string {
    const now = new Date();
    const rawDate =
      this.bill?.receipt_date ||
      this.bill?.header?.receipt_date ||
      this.bill?.created_at ||
      this.bill?.header?.created_at;

    let dateStr = '';
    if (typeof rawDate === 'string') {
      const m = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        dateStr = `${m[3]}-${m[2]}-${m[1]}`;
      }
    }
    if (!dateStr && rawDate) {
      const parsed = new Date(rawDate);
      if (!isNaN(parsed.getTime())) {
        const d = String(parsed.getDate()).padStart(2, '0');
        const mo = String(parsed.getMonth() + 1).padStart(2, '0');
        dateStr = `${d}-${mo}-${parsed.getFullYear()}`;
      }
    }
    if (!dateStr) {
      const d = String(now.getDate()).padStart(2, '0');
      const mo = String(now.getMonth() + 1).padStart(2, '0');
      dateStr = `${d}-${mo}-${now.getFullYear()}`;
    }

    const format12h = (h24: number, min: number) => {
      const ampm = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 || 12;
      return `${String(h12).padStart(2, '0')}:${String(min).padStart(2, '0')} ${ampm}`;
    };

    let timeStr = '';
    const printedAt = this.bill?.printed_at;
    if (printedAt instanceof Date && !isNaN(printedAt.getTime())) {
      timeStr = format12h(printedAt.getHours(), printedAt.getMinutes());
    } else {
      const rawCreated = this.bill?.created_at || this.bill?.header?.created_at;
      if (typeof rawCreated === 'string') {
        // MSSQL datetime/GETDATE() is returned in server local time with a trailing Z
        const tMatch = rawCreated.match(/T(\d{2}):(\d{2})/);
        if (tMatch) {
          timeStr = format12h(parseInt(tMatch[1], 10), parseInt(tMatch[2], 10));
        }
      } else if (rawCreated instanceof Date && !isNaN(rawCreated.getTime())) {
        timeStr = format12h(rawCreated.getHours(), rawCreated.getMinutes());
      }
    }

    if (!timeStr) {
      timeStr = format12h(now.getHours(), now.getMinutes());
    }

    return `${dateStr}, ${timeStr}`;
  }

  print(): void {
    const content = document.getElementById('thermal-receipt');

    if (!content) return;

    const win = window.open('', '', 'width=320,height=600');

    if (!win) return;

    // Styles must be inlined here: the popup window is a separate document
    // and cannot see this component's scoped Angular stylesheet.
    win.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Receipt</title>
          <style>
            @page { size: 80mm auto; margin: 0; }
            body {
              font-family: 'Courier New', monospace;
              font-size: 8px;
              line-height: 1.2;
              margin: 0;
              padding: 3px;
            }
            .receipt { width: 280px; color: #000; font-size: 8px; }
            .text-center { text-align: center; }
            .text-right { text-align: right; }
            .logo { width: 48px; height: 48px; object-fit: contain; display: block; margin: 0 auto 3px auto; }
            hr { border: none; border-top: 1px dashed #000; margin: 4px 0; }
            .items { width: 100%; border-collapse: collapse; }
            .items th, .items td { text-align: left; font-size: 8px; padding: 1px 0; }
            .items th.text-right, .items td.text-right { text-align: right; }
            .items th.text-center, .items td.text-center { text-align: center; }
            .totals { text-align: right; margin-top: 3px; line-height: 1.2; font-size: 8px; }
            .totals h3 { font-size: 11px; margin: 2px 0; }
            .pay-info { margin: 1.5px 0; font-size: 8px; }
            .duplicate-label { margin-top: 3px; font-weight: bold; font-size: 8px; }
            h3 { font-size: 10.5px; margin: 2px 0; }
          </style>
        </head>
        <body>
          ${content.innerHTML}
          <script>
            function doPrint() {
              window.focus();
              window.print();
              window.close();
            }
            const img = document.querySelector('.logo');
            if (img && !img.complete) {
              img.onload = doPrint;
              img.onerror = doPrint;
              setTimeout(doPrint, 1200);
            } else {
              setTimeout(doPrint, 250);
            }
          </script>
        </body>
      </html>
    `);

    win.document.close();
  }
}
