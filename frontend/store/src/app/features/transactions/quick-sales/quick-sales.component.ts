import { MasterService } from '../../../core/services/masters/master.service';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  inject,
  OnDestroy,
  OnInit,
  ViewChild,
} from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { CommonModule } from '@angular/common';
import { MatOptionModule } from '@angular/material/core';
import { MatInputModule } from '@angular/material/input';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatDialog } from '@angular/material/dialog';
import { AuthStateService } from '../../../core/services/auth/auth-state.service';
import { Subject, takeUntil } from 'rxjs';
import { SnackbarService } from '../../../core/services/ui/snackbar.service';
import { ReceiptPrintComponent } from '../sales/receipt-print/receipt-print.component';
import { StoreContextService } from '../../../core/services/store-context/store-context.service';
import { SalesListComponent } from '../sales-list/sales-list.component';
import { CancelledSalesListComponent } from '../cancelled-sales-list/cancelled-sales-list.component';
import {
  formatPaymentSummary,
  PaymentEntry,
} from '../../../core/utils/payment.util';
import { getTodayDateString } from '../../../core/utils/date.util';

export interface BillTab {
  id: string;
  label: string;
  customer_name: string;
  customer_mobile: string;
  department_id: number | string;
  receipt_date: string;
  totalSellingPrice: number | string;
  total_amount: number;
  discount_percent: number;
  discount: number;
  other_amount: number;
  billAmount: number;
  cashAmount: number;
  upiAmount: number;
  isSinglePaymentAuto: boolean;
  lastEditedPaymentIndex: number | null;
  lastDiscountMode: 'percent' | 'rupee';
  items: any[];
}

@Component({
  selector: 'app-quick-sales',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatInputModule,
    MatOptionModule,
    ReceiptPrintComponent,
  ],
  templateUrl: './quick-sales.component.html',
  styleUrl: './quick-sales.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickSalesComponent implements OnInit, OnDestroy {
  salesForm!: FormGroup;
  products: any[] = [];
  billAmount: number = 0.0;
  departments: any[] = [];
  stockMap = new Map<number, number>();
  totalSellingPrice: number | string = 0.0;
  totalCgst: number | string = 0.0;
  totalSgst: number | string = 0.0;
  receiptData: any;
  showReceipt = false;
  isSaving = false;
  lastDiscountMode: 'percent' | 'rupee' = 'rupee';
  readonly paymentModes = ['Cash', 'UPI'];
  private isSinglePaymentAuto = true;
  private lastEditedPaymentIndex: number | null = null;

  // Multi-Tab Billing
  billTabs: BillTab[] = [];
  activeTabId: string = '';
  private tabCounter = 0;

  private destroy$ = new Subject<void>();
  readonly storeContext = inject(StoreContextService);

  @ViewChild(ReceiptPrintComponent) receiptPrint?: ReceiptPrintComponent;

  constructor(
    private fb: FormBuilder,
    private salesService: MasterService,
    public authState: AuthStateService,
    private cdr: ChangeDetectorRef,
    private notification: SnackbarService,
    private dialog: MatDialog,
  ) {
    this.buildForm();
  }

  ngOnInit(): void {
    this.buildForm();
    this.initBillTabs();
    this.watchHeaderFields();
    this.loadProducts();
    this.loadDepartments();

    // ⚡ Real-time stock sync listener:
    // When a sale is cancelled or stock changes, immediately update product stock in sales billing at that exact moment!
    this.salesService.stockUpdated$
      .pipe(takeUntil(this.destroy$))
      .subscribe((evt) => {
        if (evt?.items && Array.isArray(evt.items)) {
          evt.items.forEach((it: any) => {
            const pId = Number(it.product_id || it.id);
            const qty = Number(it.qty || 0);
            if (pId && qty > 0) {
              const current = this.stockMap.get(pId) || 0;
              this.stockMap.set(pId, current + qty);
            }
          });

          // Update stock_qty and in_hand_qty on all active billing rows in form
          this.items.controls.forEach((row: AbstractControl) => {
            const pId = Number(row.get('product_id')?.value);
            if (pId) {
              const stock = this.getStock(pId);
              const qty = Number(row.get('qty')?.value || 0);
              row.patchValue(
                {
                  stock_qty: stock,
                  in_hand_qty: Math.max(0, stock - qty),
                },
                { emitEvent: false },
              );
            }
          });

          this.calculateTotals();
          this.cdr.markForCheck();
          this.cdr.detectChanges();
        }
      });

    setTimeout(() => {
      this.focusElement('prod_0');
    }, 300);
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get todayDate(): string {
    return getTodayDateString();
  }

  /* =========================================
     FORM BUILD
  ========================================= */
  buildForm(): void {
    const today = this.todayDate;
    this.salesForm = this.fb.group({
      order_no: [''],
      invoice_no: ['Auto on Payment'],
      customer_name: [''],
      customer_mobile: [''],
      receipt_date: [today, Validators.required],
      department_id: ['', Validators.required],
      discount_percent: [0, [Validators.min(0), Validators.max(100)]],
      discount: [0, Validators.min(0)],
      total_amount: [0, Validators.min(0)],
      bill_amount: [0, Validators.min(0)],
      other_amount: [0, Validators.min(0)],
      payment_mode: ['Cash', Validators.required],
      cheque_date: [''],
      cheque_no: [''],
      bank_name: [''],
      payments: this.fb.array([
        this.createPaymentRow('Cash', 0),
        this.createPaymentRow('UPI', 0),
      ]),
      items: this.fb.array([]),
    });
  }

  get payments(): FormArray {
    return this.salesForm.get('payments') as FormArray;
  }

  createPaymentRow(mode = 'Cash', amount = 0): FormGroup {
    return this.fb.group({
      payment_mode: [mode, Validators.required],
      amount: [amount, [Validators.required, Validators.min(0)]],
    });
  }

  getPaymentsRaw(): PaymentEntry[] {
    return this.payments.controls.map((c) => ({
      payment_mode: String(c.get('payment_mode')?.value || 'Cash'),
      amount: Math.round((Number(c.get('amount')?.value) || 0) * 100) / 100,
    }));
  }

  get totalPaidAmount(): number {
    const sum = this.payments.controls.reduce(
      (acc, c) => acc + (Number(c.get('amount')?.value) || 0),
      0,
    );
    return Math.round(sum * 100) / 100;
  }

  get remainingPaymentAmount(): number {
    return Math.round((this.billAmount - this.totalPaidAmount) * 100) / 100;
  }

  private setTwoPaymentRows(cashAmount: number, upiAmount: number): void {
    while (this.payments.length) {
      this.payments.removeAt(0);
    }
    this.payments.push(this.createPaymentRow('Cash', cashAmount));
    this.payments.push(this.createPaymentRow('UPI', upiAmount));
  }

  get hasValidItems(): boolean {
    return this.items.controls.some(
      (c) => !!c.get('product_id')?.value && Number(c.get('qty')?.value) > 0,
    );
  }

  get isPaymentComplete(): boolean {
    if (!this.hasValidItems) return false;
    return Math.abs(this.remainingPaymentAmount) <= 0.01;
  }

  get canSaveAndPrint(): boolean {
    return !this.isSaving && this.isPaymentComplete;
  }

  private syncSummaryPaymentMode(): void {
    const summary = formatPaymentSummary(this.getPaymentsRaw(), 'Cash');
    this.salesForm.patchValue({ payment_mode: summary }, { emitEvent: false });
  }

  onPaymentAmountFocus(index: number, event: FocusEvent): void {
    const inputEl = event.target as HTMLInputElement;
    if (this.remainingPaymentAmount > 0.009) {
      const ctrl = this.payments.at(index)?.get('amount');
      const currentVal = Number(ctrl?.value || 0);
      if (ctrl && (currentVal === 0 || (index === 1 && this.lastEditedPaymentIndex !== index))) {
        const updated = Math.round((currentVal + this.remainingPaymentAmount) * 100) / 100;
        ctrl.setValue(updated, { emitEvent: false });
        if (index === 0) {
          this.isSinglePaymentAuto = false;
        }
        this.syncSummaryPaymentMode();
        this.cdr.markForCheck();
      }
    }
    setTimeout(() => inputEl?.select(), 0);
  }

  onPaymentAmountInput(index: number): void {
    const ctrl = this.payments.at(index)?.get('amount');
    if (ctrl) {
      const val = Number(ctrl.value);
      if (val < 0) {
        ctrl.setValue(0, { emitEvent: false });
      }
    }
    this.lastEditedPaymentIndex = index;
    if (index === 0) {
      this.isSinglePaymentAuto = false;
    } else if (index === 1 && this.isSinglePaymentAuto) {
      const upiVal = Math.max(0, Number(this.payments.at(1)?.get('amount')?.value || 0));
      const cashRem = Math.max(0, Math.round((this.billAmount - upiVal) * 100) / 100);
      this.payments.at(0)?.patchValue({ amount: cashRem }, { emitEvent: false });
    }
    this.syncSummaryPaymentMode();
    this.cdr.markForCheck();
  }

  onPaymentAmountEnter(index: number, event: Event): void {
    event.preventDefault();
    if (index === 0) {
      this.focusElement('pay_amt_1');
    }
  }

  loadDepartments(): void {
    this.storeContext.refresh().then(() => {
      this.departments = this.storeContext.departments();

      const selected =
        this.storeContext.selectedDepartmentId() ?? this.departments[0]?.id;

      if (selected != null) {
        this.salesForm.patchValue({ department_id: selected });
        this.cdr.markForCheck();
        this.loaddepartmentstock(+selected);
      }
    });
  }

  onDepartmentChange(event: Event) {
    const deptId = +(event.target as HTMLSelectElement).value;
    this.storeContext.selectDepartment(deptId);
    this.loaddepartmentstock(deptId);
  }

  loaddepartmentstock(deptId: number) {
    this.salesService.getStockByDepartment(deptId).subscribe({
      next: (res) => {
        this.stockMap.clear();
        (res || []).forEach((item: any) => {
          const pId = Number(item.product_id);
          const baseQty = Number(item.stock_qty || 0);
          const adj = this.salesService.getStockAdjustment(pId);
          this.stockMap.set(pId, baseQty + adj);
        });

        // Ensure any locally adjusted products not present in server response are included
        const allAdj = this.salesService.getAllStockAdjustments();
        Object.keys(allAdj).forEach((k) => {
          const pId = Number(k);
          if (!this.stockMap.has(pId)) {
            this.stockMap.set(pId, allAdj[k]);
          }
        });

        this.items.controls.forEach((_, idx) => {
          this.calculateRow(idx);
        });
        this.calculateTotals();
        this.cdr.markForCheck();
      },
      error: (err) => console.error('Error loading stock', err),
    });
  }

  loadProducts(): void {
    this.salesService.getProducts().subscribe({
      next: (res) => {
        this.products = this.mergePriceEditable(res);
        console.log('products', this.products);
        this.cdr.markForCheck();
      },
      error: (err) => console.error(err),
    });
  }

  private mergePriceEditable(products: any[]): any[] {
    try {
      const raw = localStorage.getItem('store_product_price_editable_overrides');
      const map: Record<string, boolean> = raw ? JSON.parse(raw) : {};
      return (products || []).map((p) => {
        const idKey = String(p.id);
        const codeKey = p.product_code
          ? String(p.product_code).trim().toLowerCase()
          : '';
        let isEditable = false;
        if (idKey && map[idKey] !== undefined) {
          isEditable = !!map[idKey];
        } else if (codeKey && map[codeKey] !== undefined) {
          isEditable = !!map[codeKey];
        } else {
          isEditable = !!(
            p.is_price_editable === 1 ||
            p.is_price_editable === true ||
            p.is_price_editable === '1' ||
            p.is_price_editable === 'Y'
          );
        }
        return {
          ...p,
          is_price_editable: isEditable ? 1 : 0,
        };
      });
    } catch {
      return products;
    }
  }

  isDuplicateProduct(productId: number, currentIndex: number): boolean {
    return this.items.controls.some((row, index) => {
      return (
        index !== currentIndex && row.get('product_id')?.value === productId
      );
    });
  }

  getStock(productId: number | string): number {
    if (!productId) return 0;
    const numId = Number(productId);
    return this.stockMap.get(numId) ?? 0;
  }

  getFilteredProducts(row: AbstractControl): any[] {
    const rawVal = row.get('product_name')?.value;
    if (!rawVal || typeof rawVal !== 'string') {
      return this.products;
    }
    const filter = rawVal.trim().toLowerCase();
    if (!filter) {
      return this.products;
    }

    const selectedProdId = row.get('product_id')?.value;
    const selectedProd = this.products.find((p) => p.id === selectedProdId);
    if (selectedProd && selectedProd.product_name?.toLowerCase() === filter) {
      return this.products;
    }

    return this.products.filter(
      (p) =>
        p.product_name?.toLowerCase().includes(filter) ||
        p.product_code?.toString().toLowerCase().includes(filter),
    );
  }

  trackByProductId(index: number, item: any): any {
    return item?.id ?? index;
  }

  selectProduct(product: any, index: number): boolean {
    if (!product) return false;

    if (this.isDuplicateProduct(product.id, index)) {
      this.notification.error('This product is already added in another row');
      const row = this.items.at(index);
      row.patchValue(
        {
          product_id: '',
          product_code: '',
          product_name: '',
          mrp_type: 'RL',
          SL_MRP: 0,
          retail_mrp: 0,
          mrp: 0,
          selling_price: 0,
          amount: 0,
          in_hand_qty: 0,
        },
        { emitEvent: false },
      );
      return false;
    }

    const stock = this.getStock(product.id);
    if (this.stockMap.size > 0 && stock <= 0) {
      this.notification.error(`Product "${product.product_name}" is out of stock`);
      const row = this.items.at(index);
      row.patchValue(
        {
          product_id: '',
          product_code: '',
          product_name: '',
          mrp_type: 'RL',
          SL_MRP: 0,
          retail_mrp: 0,
          mrp: 0,
          selling_price: 0,
          amount: 0,
          in_hand_qty: 0,
        },
        { emitEvent: false },
      );
      return false;
    }

    const row = this.items.at(index);
    const qty = +row.get('qty')?.value || 1;
    const inHand = Math.max(0, stock - qty);
    const retailMrp = Number(product.mrp ?? product.selling_price ?? 0);
    const slMrp = Number(product.SL_MRP ?? 0);

    row.patchValue(
      {
        product_id: product.id,
        product_code: product.product_code,
        product_name: product.product_name,
        author: product.author_name,
        publisher: product.publisher_name,
        unit: product.unit,
        mrp_type: 'RL',
        SL_MRP: slMrp,
        retail_mrp: retailMrp,
        mrp: retailMrp,
        cost_price: product.cost_price,
        selling_price: retailMrp,
        is_price_editable: !!(
          product.is_price_editable === 1 ||
          product.is_price_editable === true ||
          product.is_price_editable === '1' ||
          product.is_price_editable === 'Y'
        ),
        gst_percent: +product.gst_percent,
        stock_qty: stock,
        in_hand_qty: inHand,
      },
      { emitEvent: false },
    );

    this.calculateRow(index);
    this.calculateTotals();
    this.cdr.markForCheck();
    this.focusElement('qty_' + index);
    return true;
  }

  onProductSearchChange(index: number, event: Event): void {
    const row = this.items.at(index);
    const text = (event.target as HTMLInputElement).value;
    const currentId = row.get('product_id')?.value;
    const currentProd = this.products.find((p) => p.id === currentId);
    if (currentProd && currentProd.product_name !== text) {
      row.patchValue(
        {
          product_id: '',
          product_code: '',
          mrp_type: 'RL',
          SL_MRP: 0,
          retail_mrp: 0,
          mrp: 0,
          selling_price: 0,
          amount: 0,
          in_hand_qty: 0,
        },
        { emitEvent: false },
      );
      this.calculateRow(index);
      this.calculateTotals();
    }
  }

  onProductSelect(event: any, index: number): void {
    const rawValue = event.target.value;
    if (!rawValue) return;
    const productId = +rawValue;
    const product = this.products.find((p) => Number(p.id) === productId);
    if (product) {
      this.selectProduct(product, index);
    }
  }

  onProductCodeEnter(index: number): void {
    const row = this.items.at(index);
    const code = row.get('product_code')?.value;

    if (!code) return;

    const product = this.products.find(
      (p) => p.product_code?.toString().toLowerCase() === code.toString().toLowerCase(),
    );

    if (!product) {
      this.notification.error('Product not found');
      return;
    }

    this.selectProduct(product, index);
  }

  loadInvoiceNo(): void {
    this.salesService.getNextInvoice().subscribe({
      next: (res) => {
        this.salesForm.patchValue({
          invoice_no: res.invoice_no,
        });
      },
      error: (err) => {
        console.error('Invoice error', err);
      },
    });
  }

  get items(): FormArray {
    return this.salesForm.get('items') as FormArray;
  }

  createRow(): FormGroup {
    return this.fb.group({
      product_id: ['', Validators.required],
      product_code: ['', Validators.required],
      product_name: ['', Validators.required],
      author: [''],
      publisher: [''],
      qty: [1, [Validators.required, Validators.min(1)]],
      unit: ['Nos'],
      gst_percent: [0],
      mrp_type: ['RL'],
      SL_MRP: [0.0],
      retail_mrp: [0.0],
      mrp: [0.0],
      cost_price: [0.0],
      selling_price: [0.0],
      is_price_editable: [false],
      stock_qty: [0.0],
      in_hand_qty: [0],
      cgst: [0.0],
      sgst: [0.0],
      amount: [0.0],
    });
  }

  private attachRowListeners(row: FormGroup): void {
    row.valueChanges.subscribe(() => {
      this.calculateRow(row);
      this.calculateTotals();
    });

    row.get('product_code')?.valueChanges.subscribe((code: string) => {
      const product = this.products.find((p) => p.product_code === code);
      if (!product) return;

      const stock = this.getStock(product.id);
      if (this.stockMap.size > 0 && stock <= 0) {
        this.notification.error(`Product "${product.product_name}" is out of stock`);
        row.patchValue(
          {
            product_id: '',
            product_name: '',
          },
          { emitEvent: false },
        );
        return;
      }

      const qty = +row.get('qty')?.value || 1;
      const inHand = Math.max(0, stock - qty);
      const retailMrp = Number(product.mrp ?? product.selling_price ?? 0);
      const slMrp = Number(product.SL_MRP ?? 0);

      row.patchValue(
        {
          product_id: product.id,
          product_name: product.product_name,
          author: product.author_name,
          publisher: product.publisher_name,
          unit: product.unit,
          mrp_type: 'RL',
          SL_MRP: slMrp,
          retail_mrp: retailMrp,
          mrp: retailMrp,
          cost_price: product.cost_price,
          selling_price: retailMrp,
          is_price_editable: !!(
            product.is_price_editable === 1 ||
            product.is_price_editable === true ||
            product.is_price_editable === '1' ||
            product.is_price_editable === 'Y'
          ),
          cgst: product.gst_percent,
          sgst: product.gst_percent,
          stock_qty: stock,
          in_hand_qty: inHand,
        },
        { emitEvent: false },
      );

      this.calculateRow(row);
    });
  }

  addRow(): void {
    const lastIndex = this.items.length - 1;

    if (lastIndex >= 0) {
      const lastRow = this.items.at(lastIndex);
      if (lastRow.invalid) {
        lastRow.markAllAsTouched();
        this.notification.error(
          'Please complete current row before adding new one',
        );
        return;
      }
    }

    const row = this.createRow();
    this.items.push(row);
    this.attachRowListeners(row);
  }

  removeRow(index: number): void {
    if (this.items.length === 1) {
      this.items.at(0).reset({
        product_id: '',
        product_code: '',
        product_name: '',
        author: '',
        publisher: '',
        qty: 1,
        unit: 'Nos',
        gst_percent: 0,
        mrp_type: 'RL',
        SL_MRP: 0.0,
        retail_mrp: 0.0,
        mrp: 0.0,
        cost_price: 0.0,
        selling_price: 0.0,
        stock_qty: 0.0,
        in_hand_qty: 0,
        cgst: 0.0,
        sgst: 0.0,
        amount: 0.0,
      });
      this.calculateTotals();
      this.cdr.markForCheck();
      return;
    }
    this.items.removeAt(index);
    this.calculateTotals();
    this.cdr.markForCheck();
  }

  watchHeaderFields(): void {
    this.salesForm
      .get('discount')
      ?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.calculateBill());

    this.salesForm
      .get('other_amount')
      ?.valueChanges.pipe(takeUntil(this.destroy$))
      .subscribe(() => this.calculateBill());
  }

  trackByRow(index: number, row: any): any {
    return row;
  }

  focusElement(id: string): void {
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) {
        el.focus();
        if (el instanceof HTMLInputElement) {
          el.select();
        }
      }
    }, 50);
  }

  onCodeEnter(index: number, event: Event): void {
    event.preventDefault();
    const row = this.items.at(index);
    const code = row.get('product_code')?.value;

    if (code) {
      this.onProductCodeEnter(index);
      if (row.get('product_id')?.value) {
        this.focusElement('qty_' + index);
        return;
      }
    }
    this.focusElement('prod_' + index);
  }

  onProductEnter(index: number, event: Event): void {
    event.preventDefault();
    const row = this.items.at(index);
    const productId = row.get('product_id')?.value;

    if (productId) {
      this.focusElement('qty_' + index);
      return;
    }

    const typed = (row.get('product_name')?.value || '').toString().trim().toLowerCase();
    if (!typed) {
      this.focusElement('qty_' + index);
      return;
    }

    let matched = this.products.find(
      (p) =>
        p.product_code?.toString().toLowerCase() === typed ||
        p.product_name?.toLowerCase() === typed,
    );

    if (!matched) {
      matched = this.products.find(
        (p) =>
          p.product_code?.toString().toLowerCase().includes(typed) ||
          p.product_name?.toLowerCase().includes(typed),
      );
    }

    if (matched) {
      this.selectProduct(matched, index);
    } else {
      this.notification.error('Product not found');
    }
  }

  onQtyEnter(index: number, event: Event): void {
    event.preventDefault();
    this.focusElement('mrp_type_' + index);
  }

  onMrpTypeChange(index: number): void {
    const row = this.items.at(index);
    if (!row) return;

    const mrpType = row.get('mrp_type')?.value === 'SL' ? 'SL' : 'RL';
    const chosenRate =
      mrpType === 'SL'
        ? Number(row.get('SL_MRP')?.value ?? 0)
        : Number(row.get('retail_mrp')?.value ?? row.get('mrp')?.value ?? 0);

    row.patchValue(
      {
        mrp: chosenRate,
        selling_price: chosenRate,
      },
      { emitEvent: false },
    );

    this.calculateRow(index);
    this.calculateTotals();
    this.cdr.markForCheck();
  }

  onMrpTypeEnter(index: number, event: Event): void {
    event.preventDefault();
    const row = this.items.at(index);
    if (row?.get('is_price_editable')?.value) {
      this.focusElement('rate_' + index);
    } else {
      this.focusElement('add_' + index);
    }
  }

  onRateEnter(index: number, event: Event): void {
    event.preventDefault();
    this.focusElement('add_' + index);
  }

  onRateInput(index: number): void {
    this.calculateRow(index);
    this.calculateTotals();
  }

  onQtyKeyDown(event: KeyboardEvent, row: AbstractControl): void {
    if (event.key === 'ArrowUp') {
      const productId = Number(row.get('product_id')?.value);
      const stock = this.getStock(productId);
      const currentQty = Number(row.get('qty')?.value) || 0;
      if (this.stockMap.size > 0 && currentQty >= stock) {
        event.preventDefault();
        this.notification.error(`Cannot increase quantity. In-hand stock is 0 (Max available: ${stock})`);
      }
    }
  }

  addRowAndFocus(targetIndex?: number): void {
    const prevCount = this.items.length;
    this.addRow();
    if (this.items.length > prevCount) {
      const nextIdx = targetIndex !== undefined && targetIndex < this.items.length ? targetIndex : this.items.length - 1;
      this.focusElement('prod_' + nextIdx);
    }
  }

  calculateRow(target: number | AbstractControl): void {
    const row = typeof target === 'number' ? this.items.at(target) : target;
    if (!row) return;

    const rawProductId = row.get('product_id')?.value;
    if (!rawProductId) return;

    const productId = Number(rawProductId);
    let qty = +row.get('qty')?.value || 0;
    const stock = this.getStock(productId);
    const qtyControl = row.get('qty');

    if (this.stockMap.size > 0 && stock > 0 && qty > stock) {
      this.notification.error(`Cannot increase quantity. In-hand stock is 0 (Max available: ${stock})`);
      qty = stock;
      qtyControl?.setValue(stock, { emitEvent: false });
    } else if (this.stockMap.size > 0 && stock <= 0) {
      this.notification.error(`Product is out of stock`);
      qty = 0;
      qtyControl?.setValue(0, { emitEvent: false });
    }

    if (qtyControl?.hasError('stock')) {
      const errors = { ...qtyControl.errors };
      delete errors['stock'];
      qtyControl.setErrors(
        Object.keys(errors).length ? errors : null,
      );
    }

    const price = +row.get('selling_price')?.value || 0;
    const gst = +row.get('gst_percent')?.value || 0;

    const basic = qty * price;
    const cgst = (basic * gst) / 100 / 2;
    const sgst = (basic * gst) / 100 / 2;
    const amount = basic + cgst + sgst;

    const inHand = Math.max(0, stock - qty);

    row.patchValue(
      {
        in_hand_qty: inHand,
        cgst: cgst.toFixed(2),
        sgst: sgst.toFixed(2),
        amount: amount.toFixed(2),
      },
      { emitEvent: false },
    );
  }

  onDiscountPercentInput(event: Event): void {
    this.lastDiscountMode = 'percent';
    const input = event.target as HTMLInputElement;
    const rawVal = input.value;

    if (rawVal === '' || rawVal === null) {
      this.salesForm.patchValue(
        {
          discount_percent: '',
          discount: 0,
        },
        { emitEvent: false },
      );
      this.calculateBill();
      this.cdr.markForCheck();
      return;
    }

    let percent = parseFloat(rawVal) || 0;
    if (percent < 0) percent = 0;
    if (percent > 100) percent = 100;

    const total = Number(this.salesForm.get('total_amount')?.value || 0);
    const rupee = total > 0 ? (total * percent) / 100 : 0;
    const roundedRupee = Number(rupee.toFixed(2));

    this.salesForm.patchValue(
      {
        discount: roundedRupee,
      },
      { emitEvent: false },
    );

    this.calculateBill();
    this.cdr.markForCheck();
  }

  onDiscountRupeeInput(event: Event): void {
    this.lastDiscountMode = 'rupee';
    const input = event.target as HTMLInputElement;
    const rawVal = input.value;

    if (rawVal === '' || rawVal === null) {
      this.salesForm.patchValue(
        {
          discount: '',
          discount_percent: 0,
        },
        { emitEvent: false },
      );
      this.calculateBill();
      this.cdr.markForCheck();
      return;
    }

    let rupee = parseFloat(rawVal) || 0;
    if (rupee < 0) rupee = 0;

    const total = Number(this.salesForm.get('total_amount')?.value || 0);
    const percent = total > 0 ? (rupee / total) * 100 : 0;
    const roundedPercent = Number(percent.toFixed(2));

    this.salesForm.patchValue(
      {
        discount_percent: roundedPercent,
      },
      { emitEvent: false },
    );

    this.calculateBill();
    this.cdr.markForCheck();
  }

  calculateTotals(): void {
    let totalSp = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let total = 0;

    this.items.controls.forEach((row: AbstractControl) => {
      const qty = Number(row.get('qty')?.value || 0);
      const price = Number(row.get('selling_price')?.value || 0);
      const gst = Number(row.get('gst_percent')?.value || 0);

      const basic = qty * price;
      const cgst = (basic * gst) / 200;
      const sgst = (basic * gst) / 200;
      totalSp += basic;
      totalCgst += cgst;
      totalSgst += sgst;
      total += basic + cgst + sgst;
    });

    this.totalSellingPrice = totalSp.toFixed(2);
    this.totalCgst = totalCgst.toFixed(2);
    this.totalSgst = totalSgst.toFixed(2);

    this.salesForm.patchValue(
      {
        total_amount: +total.toFixed(2),
      },
      { emitEvent: false },
    );

    const totalAmt = +total.toFixed(2);
    if (this.lastDiscountMode === 'percent') {
      const percent = Number(this.salesForm.get('discount_percent')?.value || 0);
      const rupeeDiscount = totalAmt > 0 ? (totalAmt * percent) / 100 : 0;
      this.salesForm.patchValue(
        { discount: Number(rupeeDiscount.toFixed(2)) },
        { emitEvent: false },
      );
    } else {
      const rupee = Number(this.salesForm.get('discount')?.value || 0);
      const percent = totalAmt > 0 ? (rupee / totalAmt) * 100 : 0;
      this.salesForm.patchValue(
        { discount_percent: Number(percent.toFixed(2)) },
        { emitEvent: false },
      );
    }

    this.calculateBill();
  }

  calculateBill(): void {
    const total = Number(this.salesForm.get('total_amount')?.value || 0);
    const discount = Number(this.salesForm.get('discount')?.value || 0);
    const other = Number(this.salesForm.get('other_amount')?.value || 0);

    const bill = total + other - discount;
    const roundedBill = this.roundAmount(bill);
    this.billAmount = roundedBill;
    this.salesForm.patchValue(
      {
        bill_amount: +bill.toFixed(2),
      },
      { emitEvent: false },
    );

    if (this.isSinglePaymentAuto) {
      this.payments.at(0)?.patchValue({ amount: roundedBill }, { emitEvent: false });
      this.payments.at(1)?.patchValue({ amount: 0 }, { emitEvent: false });
    }
    this.syncSummaryPaymentMode();
    this.snapshotCurrentTab();
  }

  roundAmount(value: number): number {
    return Math.floor(value + 0.5);
  }

  resetForm(): void {
    while (this.items.length) {
      this.items.removeAt(0);
    }

    const today = this.todayDate;

    this.salesForm.reset({
      order_no: '',
      invoice_no: 'Auto on Payment',
      customer_name: '',
      customer_mobile: '',
      receipt_date: today,
      department_id: this.salesForm.get('department_id')?.value || '',
      discount_percent: 0,
      discount: 0,
      total_amount: 0,
      bill_amount: 0,
      other_amount: 0,
      payment_mode: 'Cash',
      cheque_date: '',
      cheque_no: '',
      bank_name: '',
    });

    this.lastDiscountMode = 'rupee';
    this.billAmount = 0;
    this.isSinglePaymentAuto = true;
    this.lastEditedPaymentIndex = null;
    this.setTwoPaymentRows(0, 0);
    this.addRow();
  }

  /* =========================================
     MULTI-TAB BILLING
  ========================================= */
  private createEmptyTab(): BillTab {
    this.tabCounter += 1;
    const today = this.todayDate;
    const deptId =
      this.salesForm?.get('department_id')?.value ||
      this.storeContext.selectedDepartmentId() ||
      this.departments[0]?.id ||
      '';
    return {
      id: `tab_${this.tabCounter}_${Date.now()}`,
      label: `Bill ${this.tabCounter}`,
      customer_name: '',
      customer_mobile: '',
      department_id: deptId,
      receipt_date: today,
      totalSellingPrice: 0,
      total_amount: 0,
      discount_percent: 0,
      discount: 0,
      other_amount: 0,
      billAmount: 0,
      cashAmount: 0,
      upiAmount: 0,
      isSinglePaymentAuto: true,
      lastEditedPaymentIndex: null,
      lastDiscountMode: 'rupee',
      items: [],
    };
  }

  private initBillTabs(): void {
    this.tabCounter = 0;
    const firstTab = this.createEmptyTab();
    this.billTabs = [firstTab];
    this.activeTabId = firstTab.id;
    this.addRow();
    this.snapshotCurrentTab();
  }

  trackByTabId(_index: number, tab: BillTab): string {
    return tab.id;
  }

  getTabAmount(tab: BillTab): number {
    if (tab.id === this.activeTabId) {
      return this.hasValidItems ? this.billAmount : 0;
    }
    const hasItems = (tab.items || []).some(
      (it: any) => !!it.product_id && Number(it.qty) > 0,
    );
    return hasItems ? Number(tab.billAmount || 0) : 0;
  }

  private snapshotCurrentTab(): void {
    if (!this.activeTabId || !this.billTabs.length || !this.salesForm) return;
    const idx = this.billTabs.findIndex((t) => t.id === this.activeTabId);
    if (idx < 0) return;

    this.billTabs[idx] = {
      ...this.billTabs[idx],
      customer_name: this.salesForm.get('customer_name')?.value || '',
      customer_mobile: this.salesForm.get('customer_mobile')?.value || '',
      department_id: this.salesForm.get('department_id')?.value || '',
      receipt_date: this.todayDate,
      totalSellingPrice: this.totalSellingPrice,
      total_amount: Number(this.salesForm.get('total_amount')?.value || 0),
      discount_percent: Number(this.salesForm.get('discount_percent')?.value || 0),
      discount: Number(this.salesForm.get('discount')?.value || 0),
      other_amount: Number(this.salesForm.get('other_amount')?.value || 0),
      billAmount: this.billAmount,
      cashAmount: Number(this.payments.at(0)?.get('amount')?.value || 0),
      upiAmount: Number(this.payments.at(1)?.get('amount')?.value || 0),
      isSinglePaymentAuto: this.isSinglePaymentAuto,
      lastEditedPaymentIndex: this.lastEditedPaymentIndex,
      lastDiscountMode: this.lastDiscountMode,
      items: this.items.controls.map((c) => c.getRawValue()),
    };
  }

  private loadTabIntoForm(tab: BillTab): void {
    while (this.items.length) {
      this.items.removeAt(0);
    }

    const fallbackDept =
      tab.department_id ||
      this.storeContext.selectedDepartmentId() ||
      this.departments[0]?.id ||
      '';

    this.salesForm.patchValue(
      {
        order_no: '',
        invoice_no: 'Auto on Payment',
        customer_name: tab.customer_name || '',
        customer_mobile: tab.customer_mobile || '',
        department_id: fallbackDept,
        receipt_date: this.todayDate,
        discount_percent: tab.discount_percent || 0,
        discount: tab.discount || 0,
        total_amount: tab.total_amount || 0,
        bill_amount: tab.billAmount || 0,
        other_amount: tab.other_amount || 0,
        cheque_date: '',
        cheque_no: '',
        bank_name: '',
      },
      { emitEvent: false },
    );

    this.lastDiscountMode = tab.lastDiscountMode || 'rupee';
    this.totalSellingPrice = tab.totalSellingPrice || 0;
    this.billAmount = Number(tab.billAmount || 0);
    this.isSinglePaymentAuto = tab.isSinglePaymentAuto ?? true;
    this.lastEditedPaymentIndex = tab.lastEditedPaymentIndex ?? null;

    this.setTwoPaymentRows(Number(tab.cashAmount || 0), Number(tab.upiAmount || 0));

    const tabItems = tab.items || [];
    if (tabItems.length > 0) {
      tabItems.forEach((itemData: any) => {
        const row = this.createRow();
        const pId = Number(itemData.product_id);
        const stock = pId ? this.getStock(pId) : Number(itemData.stock_qty || 0);
        const qty = Number(itemData.qty || 1);
        const inHand = pId && this.stockMap.size > 0
          ? Math.max(0, stock - qty)
          : Number(itemData.in_hand_qty || 0);

        row.patchValue(
          {
            product_id: itemData.product_id || '',
            product_code: itemData.product_code || '',
            product_name: itemData.product_name || '',
            author: itemData.author || '',
            publisher: itemData.publisher || '',
            qty,
            unit: itemData.unit || 'Nos',
            gst_percent: itemData.gst_percent || 0,
            mrp_type: itemData.mrp_type || 'RL',
            SL_MRP: itemData.SL_MRP || 0,
            retail_mrp: itemData.retail_mrp || 0,
            mrp: itemData.mrp || 0,
            cost_price: itemData.cost_price || 0,
            selling_price: itemData.selling_price || 0,
            is_price_editable: !!itemData.is_price_editable,
            stock_qty: stock,
            in_hand_qty: inHand,
            cgst: itemData.cgst || 0,
            sgst: itemData.sgst || 0,
            amount: itemData.amount || 0,
          },
          { emitEvent: false },
        );

        this.items.push(row);
        this.attachRowListeners(row);
      });
    } else {
      this.addRow();
    }

    this.syncSummaryPaymentMode();
    this.cdr.markForCheck();
  }

  openNewBillTab(): void {
    this.snapshotCurrentTab();
    const newTab = this.createEmptyTab();
    this.billTabs = [...this.billTabs, newTab];
    this.activeTabId = newTab.id;
    this.loadTabIntoForm(newTab);
    this.notification.success(`Opened ${newTab.label}`);
    setTimeout(() => this.focusElement('prod_0'), 100);
  }

  switchTab(tabId: string): void {
    if (!tabId || tabId === this.activeTabId) return;
    const target = this.billTabs.find((t) => t.id === tabId);
    if (!target) return;

    this.snapshotCurrentTab();
    this.activeTabId = target.id;
    this.loadTabIntoForm(target);

    const hasFirstProd = !!this.items.at(0)?.get('product_id')?.value;
    setTimeout(() => this.focusElement(hasFirstProd ? 'qty_0' : 'prod_0'), 100);
  }

  cycleNextTab(): void {
    if (this.billTabs.length <= 1) return;
    const curIdx = this.billTabs.findIndex((t) => t.id === this.activeTabId);
    const nextTab = this.billTabs[(curIdx + 1) % this.billTabs.length];
    if (nextTab) {
      this.switchTab(nextTab.id);
    }
  }

  closeTab(tabId: string, event?: Event): void {
    event?.stopPropagation();
    const idx = this.billTabs.findIndex((t) => t.id === tabId);
    if (idx < 0) return;

    if (this.billTabs.length <= 1) {
      this.newBill();
      return;
    }

    if (tabId === this.activeTabId) {
      this.snapshotCurrentTab();
    }

    const tab = this.billTabs[idx];
    const hasItems = (tab.items || []).some(
      (it: any) => !!it.product_id && Number(it.qty) > 0,
    );
    if (hasItems && !confirm(`Close ${tab.label} and discard its items?`)) {
      return;
    }

    this.billTabs = this.billTabs.filter((t) => t.id !== tabId);

    if (tabId === this.activeTabId) {
      const nextTab = this.billTabs[Math.min(idx, this.billTabs.length - 1)];
      this.activeTabId = nextTab.id;
      this.loadTabIntoForm(nextTab);
    }

    this.cdr.markForCheck();
    setTimeout(() => this.focusElement('prod_0'), 100);
  }

  newBill(): void {
    const hasItems = this.items.controls.some(
      (c) => !!c.get('product_id')?.value && Number(c.get('qty')?.value) > 0,
    );

    if (hasItems) {
      const confirmNew = confirm(
        'Clear this bill tab? (Tip: Press F6 to keep this bill and open a new tab).',
      );
      if (!confirmNew) return;
    }

    this.resetForm();
    this.snapshotCurrentTab();
    this.notification.success('Bill tab cleared');
    setTimeout(() => this.focusElement('prod_0'), 150);
  }

  get isPartialPayment(): boolean {
    const cash = Number(this.payments.at(0)?.get('amount')?.value || 0);
    const upi = Number(this.payments.at(1)?.get('amount')?.value || 0);
    return cash > 0 && upi > 0;
  }

  @HostListener('window:keydown', ['$event'])
  onGlobalKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!this.showReceipt && !this.isSaving && this.isPartialPayment) {
        this.saveBill();
      }
      return;
    }

    if (event.key === 'F1') {
      event.preventDefault();
      event.stopPropagation();
      this.cycleNextTab();
      return;
    }

    if (event.key === 'F6') {
      event.preventDefault();
      event.stopPropagation();
      this.openNewBillTab();
      return;
    }

    if (event.key === 'F7') {
      event.preventDefault();
      event.stopPropagation();
      this.saveWithPaymentMode('Cash');
      return;
    }

    if (event.key === 'F11') {
      event.preventDefault();
      event.stopPropagation();
      this.saveWithPaymentMode('UPI');
      return;
    }

    if (event.key === 'F8') {
      event.preventDefault();
      event.stopPropagation();
      this.openSalesList();
      return;
    }

    if (event.key === 'F9') {
      event.preventDefault();
      event.stopPropagation();
      this.newBill();
      return;
    }
  }

  saveWithPaymentMode(mode: 'Cash' | 'UPI'): void {
    if (this.showReceipt || this.isSaving) return;
    if (!this.authState.hasPrivilege('txn_quick_sales', 'add')) return;

    // 1. First select the payment mode (full bill to Cash or UPI) and update UI immediately
    this.isSinglePaymentAuto = mode === 'Cash';
    this.lastEditedPaymentIndex = null;
    this.payments.at(0)?.patchValue({
      payment_mode: 'Cash',
      amount: mode === 'Cash' ? this.billAmount : 0,
    });
    this.payments.at(1)?.patchValue({
      payment_mode: 'UPI',
      amount: mode === 'UPI' ? this.billAmount : 0,
    });
    this.syncSummaryPaymentMode();
    this.notification.success(`Payment Mode: ${mode}`);
    this.cdr.detectChanges();

    // 2. Then save and print the sale
    setTimeout(() => {
      if (!this.showReceipt && !this.isSaving) {
        this.saveBill();
      }
    }, 50);
  }

  saveBill(): void {
    if (this.isSaving) return;

    // Clean up trailing empty row if there's at least one valid filled row
    if (this.items.length > 1) {
      const lastRow = this.items.at(this.items.length - 1);
      if (!lastRow.get('product_id')?.value && !lastRow.get('product_name')?.value) {
        this.items.removeAt(this.items.length - 1);
        this.calculateTotals();
      }
    }

    if (this.salesForm.invalid) {
      this.salesForm.markAllAsTouched();
      this.notification.error('Please fill all required fields correctly');
      return;
    }

    const rawPayments = this.getPaymentsRaw();
    const validPayments = rawPayments.filter((p) => p.amount > 0);
    const paidSum = Math.round(validPayments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

    if (this.billAmount > 0 && Math.abs(paidSum - this.billAmount) > 0.01) {
      const diff = Math.round((this.billAmount - paidSum) * 100) / 100;
      this.notification.error(
        diff > 0
          ? `Remaining ₹${diff.toFixed(2)} must be entered or added to a payment mode`
          : `Payment total (₹${paidSum.toFixed(2)}) exceeds bill amount (₹${this.billAmount.toFixed(2)})`,
      );
      return;
    }

    const finalPayments: PaymentEntry[] =
      validPayments.length > 0
        ? validPayments
        : [{ payment_mode: rawPayments[0]?.payment_mode || 'Cash', amount: 0 }];

    const paymentSummary = formatPaymentSummary(finalPayments, finalPayments[0]?.payment_mode || 'Cash');

    this.isSaving = true;
    const form = this.salesForm.value;

    const payload = {
      order_no: form.order_no,
      invoice_no: form.invoice_no,
      receipt_date: this.todayDate,
      department_id: form.department_id,
      customer_name: form.customer_name,
      customer_mobile: form.customer_mobile,
      total_amount: form.total_amount,
      discount_amount: Number(form.discount || 0),
      other_charges: form.other_amount,
      bill_amount: this.billAmount,
      payment_mode: paymentSummary,
      payments: finalPayments,
      cheque_date: form.cheque_date,
      cheque_no: form.cheque_no,
      bank_name: form.bank_name,
      created_by: this.authState.user()?.id || null,
      items: this.items.value.map((item: any) => ({
        product_id: item.product_id,
        product_name: item.product_name,
        qty: item.qty,
        unit: item.unit,
        mrp: item.mrp,
        cost_price: item.cost_price,
        selling_price: item.selling_price,
        cgst: item.cgst,
        sgst: item.sgst,
        amount: item.amount,
        gst_percentage: item.gst_percent || 0,
        hsn_code: item.hsn_code || '',
      })),
    };

    this.salesService.saveSale(payload).subscribe({
      next: (res: any) => {
        this.isSaving = false;
        this.receiptData = {
          ...(res.data || {}),
          printed_at: new Date(),
          payment_mode: res.data?.payment_mode || paymentSummary,
          payments: res.data?.payments?.length ? res.data.payments : finalPayments,
        };
        this.showReceipt = true;
        this.cdr.detectChanges();

        setTimeout(() => {
          this.receiptPrint?.print();
          this.showReceipt = false;
          this.cdr.detectChanges();
        }, 300);

        // Backup completed sale locally for instant offline/list retrieval
        try {
          const completedSale = {
            id: res.data?.id || Date.now(),
            order_no: res.data?.order_no || payload.order_no,
            invoice_no: res.data?.invoice_no || payload.invoice_no,
            receipt_date: res.data?.receipt_date || payload.receipt_date,
            customer_name: payload.customer_name || 'Walk-in Customer',
            customer_mobile: payload.customer_mobile || '',
            department_id: payload.department_id,
            total_amount: payload.total_amount,
            discount_amount: payload.discount_amount,
            other_charges: payload.other_charges,
            bill_amount: payload.bill_amount,
            payment_mode: paymentSummary,
            payments: finalPayments,
            status: 'ACTIVE',
            total_items: payload.items?.length || 0,
            created_at: new Date().toISOString(),
            cashier_name: this.authState.user()?.username || this.authState.user()?.name || 'admin',
            user_name: this.authState.user()?.username || this.authState.user()?.name || 'admin',
            items: payload.items,
          };
          const raw = localStorage.getItem('store_completed_sales_backup');
          const list = raw ? JSON.parse(raw) : [];
          list.unshift(completedSale);
          localStorage.setItem('store_completed_sales_backup', JSON.stringify(list.slice(0, 100)));
        } catch (e) {
          console.warn('Could not cache completed sale', e);
        }

        if (this.billTabs.length > 1) {
          const completedIdx = this.billTabs.findIndex((t) => t.id === this.activeTabId);
          this.billTabs = this.billTabs.filter((t) => t.id !== this.activeTabId);
          const nextTab = this.billTabs[Math.min(Math.max(0, completedIdx), this.billTabs.length - 1)];
          this.activeTabId = nextTab.id;
          this.loadTabIntoForm(nextTab);
        } else {
          this.resetForm();
          this.snapshotCurrentTab();
        }
        this.loadProducts();

        const deptId = form.department_id || this.storeContext.selectedDepartmentId() || this.departments[0]?.id;
        if (deptId) {
          this.loaddepartmentstock(+deptId);
        }

        this.notification.success('Sale saved successfully');
        setTimeout(() => {
          this.focusElement('prod_0');
        }, 300);
      },
      error: (err) => {
        this.isSaving = false;
        console.error('Save sale error', err);
        this.notification.error(err?.error?.message || 'Error saving sale');
      },
    });
  }

  openSalesList(): void {
    const dialogRef = this.dialog.open(SalesListComponent, {
      width: '1100px',
      maxWidth: '95vw',
      maxHeight: '90vh',
      data: { isDialog: true },
    });

    dialogRef.afterClosed().subscribe(() => {
      // Reload stock in case a sale was cancelled from sales list
      const deptId = this.salesForm.get('department_id')?.value || this.storeContext.selectedDepartmentId() || this.departments[0]?.id;
      if (deptId) {
        this.loaddepartmentstock(+deptId);
      }
    });
  }

  openCancelledBills(): void {
    this.dialog.open(CancelledSalesListComponent, {
      width: '1150px',
      maxWidth: '96vw',
      maxHeight: '90vh',
      data: { isDialog: true },
    });
  }
}
