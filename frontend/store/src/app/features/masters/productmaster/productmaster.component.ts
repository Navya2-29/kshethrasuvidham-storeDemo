import { AfterViewInit, ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild, ViewEncapsulation } from '@angular/core';
import { NamedRef, Product, ProductPayload } from '../models/product.model';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MasterService } from '../../../core/services/masters/master.service';
import { CommonModule } from '@angular/common';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { NumbersOnlyDirective } from '../../../shared/directives/numbers-only.directive';
import { Category } from '../models/category.model';
import { finalize, forkJoin, Subject, takeUntil } from 'rxjs';
import { SettingstoreService } from '../../../core/services/setting/settingstore.service';
import { AuthStateService } from '../../../core/services/auth/auth-state.service';
import { HasPrivilegeDirective } from '../../../shared/directives/has-privilege.directive';
import { ProductStockViewDialogComponent } from '../../../shared/components/product-stock-view-dialog/product-stock-view-dialog.component';
import { RecordDamageDialogComponent } from '../../../shared/components/record-damage-dialog/record-damage-dialog.component';
import { getNextNumericCode } from '../../../core/utils/code.util';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';

@Component({
  selector: 'app-productmaster',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatTableModule,
    MatFormFieldModule,
    MatPaginatorModule,
    MatInputModule,
    MatSortModule,
    MatDialogModule,
    NumbersOnlyDirective,
    HasPrivilegeDirective,
  ],
  templateUrl: './productmaster.component.html',
  styleUrl: './productmaster.component.css',
  encapsulation: ViewEncapsulation.None,
})
export class ProductmasterComponent implements OnInit, AfterViewInit, OnDestroy {
  /* ===================================================
     TABLE
  =================================================== */
  displayedColumns: string[] = [
    'index',
    'p-code',
    'product',
    'Category',
    'Supplier',
    'Price',
    'Quantity',
    'action',
  ];

  dataSource = new MatTableDataSource<Product>([]);

  @ViewChild(MatPaginator) paginator!: MatPaginator;
  @ViewChild(MatSort) sort!: MatSort;

  /* ===================================================
     FORM / DATA
  =================================================== */
  productForm!: FormGroup;
  products: Product[] = [];
  categories: Category[] = [];
  suppliers: any[] = [];
  authors: any[] = [];
  publishers: any[] = [];
  editMode = false;
  editId?: number;
  loading = false;
  saving = false;
  isBookstore = false;
  exportingReport = false;

  // Multi author/publisher picker state
  selectedAuthors: NamedRef[] = [];
  selectedPublishers: NamedRef[] = [];
  pickedAuthorId: number | null = null;
  pickedPublisherId: number | null = null;

  /* ===================================================
     MEMORY LEAK FIX
  =================================================== */
  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private masterService: MasterService,
    private settingsStore: SettingstoreService,
    private dialog: MatDialog,
    private cdr: ChangeDetectorRef,
    public authState: AuthStateService,
  ) {
    // Product codes are free-text but typically numeric ("1", "2", ... "10") -
    // plain string sort would put "10" before "2". Sort numerically when both
    // sides parse as numbers, falling back to locale string compare otherwise.
    this.dataSource.sortingDataAccessor = (item: Product, property: string): any => {
      if (property === 'p-code') {
        const n = Number(item.product_code);
        return isNaN(n) ? item.product_code : n;
      }
      if (property === 'product') return item.product_name;
      if (property === 'Category') return item.category as any;
      if (property === 'Supplier') return item.supplier_name || 'Default Supplier';
      if (property === 'Quantity') return Number(item.current_stock ?? 0);
      return (item as any)[property];
    };
  }

  private static compareProductCode(a: string, b: string): number {
    const na = Number(a);
    const nb = Number(b);
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    return (a || '').localeCompare(b || '');
  }

  private sortProductsByCode(list: Product[]): Product[] {
    return [...list].sort((a, b) =>
      ProductmasterComponent.compareProductCode(a.product_code, b.product_code)
    );
  }

  /* ===================================================
     INIT
  =================================================== */
  ngOnInit(): void {
    this.createForm();
    this.loadInitialData();

    this.settingsStore.settings$
      .pipe(takeUntil(this.destroy$))
      .subscribe((settings) => {
        this.isBookstore = !!settings?.is_bookstore;
        this.productForm.get('author_ids')?.updateValueAndValidity();
        this.productForm.get('publisher_ids')?.updateValueAndValidity();
      });

    // ⚡ Real-time stock update listener:
    // When a sale is cancelled or stock changes, immediately update product quantity in product list at that moment!
    this.masterService.stockUpdated$
      .pipe(takeUntil(this.destroy$))
      .subscribe((evt) => {
        if (evt?.items && Array.isArray(evt.items)) {
          evt.items.forEach((it: any) => {
            const pId = Number(it.product_id || it.id);
            const qty = Number(it.qty || 0);
            const found = this.products.find((p) => p.id === pId);
            if (found && qty !== 0) {
              found.current_stock = Math.max(0, (Number(found.current_stock) || 0) + qty);
            }
            if (found && (evt.type === 'SALE_CREATED' || evt.type === 'SALE_CANCELLED')) {
              found.is_locked = 1;
            }
          });
          this.dataSource.data = [...this.products];
          this.cdr.markForCheck();
          this.cdr.detectChanges();
        }
      });
  }

  ngAfterViewInit(): void {
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /* ===================================================
     FORM
  =================================================== */
  private requiredForBookstore = (): ValidatorFn => (control: AbstractControl): ValidationErrors | null => {
    const value: number[] = control.value || [];
    return this.isBookstore && value.length === 0 ? { required: true } : null;
  };

  private createForm(): void {
    this.productForm = this.fb.group(
      {
        product_code: ['', Validators.required],
        product_name: ['', Validators.required],
        product_nameml: [''],

        unit: ['', Validators.required],
        category: ['', Validators.required],
        supplier_id: [null],

        min_qty: [0, [Validators.min(0)]],
        max_qty: [0, [Validators.min(0)]],

        cost_price: [0, Validators.required],
        SL_MRP: [0, [Validators.min(0)]],
        mrp: [0, Validators.required],
        selling_price: [0, Validators.required],

        gst_percent: [0, [Validators.min(0), Validators.max(100)]],

        sale_item: ['', Validators.required],
        is_price_editable: [false],
        hsn_code: [''],

        author_ids: [[] as number[], [this.requiredForBookstore()]],
        publisher_ids: [[] as number[], [this.requiredForBookstore()]],
      },
      { validators: [this.priceValidator, this.qtyValidator] }
    );
  }

  /* ===================================================
     FAST PAGE LOAD (parallel APIs)
  =================================================== */
  private loadInitialData(): void {
    this.loading = true;

    forkJoin({
      products: this.masterService.getProducts(),
      categories: this.masterService.getCategories(),
      suppliers: this.masterService.getSuppliers(),
      authors: this.masterService.getAll(),
      publishers: this.masterService.getPublishers(),
    })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => (this.loading = false))
      )
      .subscribe({
        next: (res: any) => {
          this.products = this.sortProductsByCode(this.mergePriceEditable(res.products));

          // Apply persistent stock adjustments (e.g. from cancelled/returned sales)
          this.products.forEach((p) => {
            const adj = this.masterService.getStockAdjustment(p.id);
            if (adj) {
              p.current_stock = (Number(p.current_stock) || 0) + adj;
            }
          });

          this.categories = res.categories;
          this.suppliers = res.suppliers || [];
          this.authors = res.authors;
          this.publishers = res.publishers;

          this.dataSource.data = [...this.products];
          if (!this.editMode) {
            this.setNextProductCode();
          }
          this.cdr.markForCheck();
          console.log('productlist', this.products);
        },
        error: (err) => {
          console.error(err);
        },
      });
  }

  /* ===================================================
     AUTHOR / PUBLISHER MULTI-SELECT
  =================================================== */
  addAuthor(): void {
    if (!this.pickedAuthorId) return;

    if (!this.selectedAuthors.some((a) => a.id === this.pickedAuthorId)) {
      const author = this.authors.find((a) => a.id === this.pickedAuthorId);
      if (author) {
        this.selectedAuthors = [...this.selectedAuthors, { id: author.id, author_name: author.author_name }];
        this.syncAuthorIds();
      }
    }
    this.pickedAuthorId = null;
  }

  removeAuthor(id: number): void {
    this.selectedAuthors = this.selectedAuthors.filter((a) => a.id !== id);
    this.syncAuthorIds();
  }

  private syncAuthorIds(): void {
    const control = this.productForm.get('author_ids');
    control?.setValue(this.selectedAuthors.map((a) => a.id));
    control?.markAsTouched();
  }

  addPublisher(): void {
    if (!this.pickedPublisherId) return;

    if (!this.selectedPublishers.some((p) => p.id === this.pickedPublisherId)) {
      const publisher = this.publishers.find((p) => p.id === this.pickedPublisherId);
      if (publisher) {
        this.selectedPublishers = [
          ...this.selectedPublishers,
          { id: publisher.id, publisher_name: publisher.publisher_name },
        ];
        this.syncPublisherIds();
      }
    }
    this.pickedPublisherId = null;
  }

  removePublisher(id: number): void {
    this.selectedPublishers = this.selectedPublishers.filter((p) => p.id !== id);
    this.syncPublisherIds();
  }

  private syncPublisherIds(): void {
    const control = this.productForm.get('publisher_ids');
    control?.setValue(this.selectedPublishers.map((p) => p.id));
    control?.markAsTouched();
  }

  /* ===================================================
     SAVE / UPDATE
  =================================================== */
  saveProduct(): void {
    if (this.productForm.invalid) {
      this.productForm.markAllAsTouched();
      return;
    }

    const raw = this.productForm.getRawValue();
    const isPriceEditable = !!raw.is_price_editable;
    const targetEditId = this.editId;
    const isEditing = this.editMode && !!targetEditId;
    const prodCode = raw.product_code?.trim();

    const payload: ProductPayload = {
      product_code: prodCode,
      product_name: raw.product_name?.trim(),
      product_nameml: raw.product_nameml?.trim() || '',

      unit: raw.unit,
      category: Number(raw.category),
      supplier_id: raw.supplier_id ? Number(raw.supplier_id) : null,

      min_qty: Number(raw.min_qty || 0),
      max_qty: Number(raw.max_qty || 0),

      cost_price: Number(raw.cost_price || 0),
      mrp: Number(raw.mrp || 0),
      SL_MRP: Number(raw.SL_MRP || 0),
      selling_price: Number(raw.selling_price || 0),

      gst_percent: Number(raw.gst_percent || 0),

      sale_item: raw.sale_item,
      is_price_editable: isPriceEditable ? 1 : 0,
      hsn_code: raw.hsn_code?.trim() || '',

      author_ids: this.isBookstore ? raw.author_ids : [],
      publisher_ids: this.isBookstore ? raw.publisher_ids : [],
    };

    this.saving = true;

    const request$ =
      isEditing
        ? this.masterService.updateProduct(targetEditId, payload)
        : this.masterService.addProduct(payload);

    request$
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => (this.saving = false))
      )
      .subscribe({
        next: (res: any) => {
          const savedId = isEditing ? targetEditId : (res?.id || res?.data?.id);
          this.savePriceEditableState(savedId, prodCode, isPriceEditable);
          this.resetForm();
          this.refreshProductsOnly();
        },
        error: (err) => {
          console.error(err);
        },
      });
  }

  /* ===================================================
     REFRESH ONLY PRODUCTS (fast)
  =================================================== */
  private refreshProductsOnly(): void {
    this.masterService
      .getProducts()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: Product[]) => {
          this.products = this.sortProductsByCode(this.mergePriceEditable(res));
          this.dataSource.data = this.products;
          if (!this.editMode) {
            this.setNextProductCode();
          }
          console.log('productlist', this.products);
        },
        error: (err) => console.error(err),
      });
  }

  isProductLocked(product?: Product | null): boolean {
    return !!(product && (product.is_locked === 1 || product.is_locked === true));
  }

  /* ===================================================
     EDIT
  =================================================== */
  editProduct(product: Product): void {
    if (this.isProductLocked(product)) return;

    this.editMode = true;
    this.editId = product.id;

    this.selectedAuthors = (product.authors || []).map((a) => ({ id: a.id, author_name: a.author_name }));
    this.selectedPublishers = (product.publishers || []).map((p) => ({ id: p.id, publisher_name: p.publisher_name }));

    this.productForm.patchValue({
      product_code: product.product_code,
      product_name: product.product_name,
      product_nameml: product.product_nameml,
      unit: product.unit,
      category: product.cid ?? product.category,
      supplier_id: product.supplier_id || null,

      min_qty: product.min_qty,
      max_qty: product.max_qty,

      cost_price: product.cost_price,
      SL_MRP: product.SL_MRP ?? 0,
      mrp: product.mrp ?? 0,
      selling_price: product.selling_price,

      gst_percent: product.gst_percent,

      sale_item: product.sale_item,
      is_price_editable: this.isProductPriceEditable(product),
      hsn_code: product.hsn_code,

      author_ids: this.selectedAuthors.map((a) => a.id),
      publisher_ids: this.selectedPublishers.map((p) => p.id),
    });

    this.productForm.get('product_code')?.disable();
  }

  /* ===================================================
     DELETE
  =================================================== */
  deleteProduct(id?: number): void {
    if (!id) return;

    const existing = this.products.find((p) => p.id === id);
    if (this.isProductLocked(existing)) return;

    if (!confirm('Delete this product?')) return;

    this.masterService
      .deleteProduct(id)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.refreshProductsOnly();
        },
        error: (err) => {
          console.error(err);
        },
      });
  }

  /* ===================================================
     RESET
  =================================================== */
  resetForm(): void {
    this.productForm.reset({
      supplier_id: null,
      min_qty: 0,
      max_qty: 0,
      cost_price: 0,
      SL_MRP: 0,
      mrp: 0,
      selling_price: 0,
      gst_percent: 0,
      is_price_editable: false,
      author_ids: [],
      publisher_ids: [],
    });

    this.selectedAuthors = [];
    this.selectedPublishers = [];
    this.pickedAuthorId = null;
    this.pickedPublisherId = null;

    this.editMode = false;
    this.editId = undefined;

    this.productForm.get('product_code')?.enable();
    this.setNextProductCode();
  }

  private setNextProductCode(): void {
    const fallback = getNextNumericCode(this.products, 'product_code');
    if (!this.editMode) {
      this.productForm.patchValue({ product_code: fallback });
    }
    this.masterService
      .getNextProductCode()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          if (!this.editMode && res?.next_code) {
            this.productForm.patchValue({ product_code: res.next_code });
          }
        },
        error: () => {
          if (!this.editMode) {
            this.productForm.patchValue({ product_code: fallback });
          }
        },
      });
  }

  /* ===================================================
     FILTER
  =================================================== */
  applyFilter(event: Event): void {
    const value = (event.target as HTMLInputElement).value;

    this.dataSource.filter = value
      .trim()
      .toLowerCase();
  }

  /* ===================================================
     VIEW STOCK
  =================================================== */
  viewProductStock(product: Product): void {
    if (!product.id) return;

    this.dialog.open(ProductStockViewDialogComponent, {
      width: '650px',
      data: {
        productId: product.id,
        productName: product.product_name,
        productCode: product.product_code,
        isPriceEditable: this.isProductPriceEditable(product),
      },
    });
  }

  /* ===================================================
     REPORT DAMAGED STOCK
  =================================================== */
  getDisplayStock(stock: any): number {
    return Math.max(0, Number(stock) || 0);
  }

  openDamageDialog(product: Product): void {
    if (!product?.id) return;

    const dialogRef = this.dialog.open(RecordDamageDialogComponent, {
      width: '500px',
      data: {
        productId: product.id,
        productName: product.product_name,
        productCode: product.product_code,
        supplierId: product.supplier_id ?? null,
        supplierName: product.supplier_name || 'Default Supplier',
        unit: product.unit || 'Nos',
        costPrice: product.cost_price || 0,
        sellingPrice: product.selling_price || 0,
        currentStock: Number(product.current_stock ?? 0),
      },
    });

    dialogRef.afterClosed().subscribe((res) => {
      if (res?.success) {
        const damagedQty = Number(res.damaged_qty || 0);
        product.current_stock = Math.max(0, (Number(product.current_stock) || 0) - damagedQty);
        this.dataSource.data = [...this.products];
        this.cdr.markForCheck();
      }
    });
  }

  /* ===================================================
     PRICE EDITABLE STATE PERSISTENCE (LOCAL & BACKEND)
  =================================================== */
  private getPriceEditableMap(): Record<string, boolean> {
    try {
      const raw = localStorage.getItem('store_product_price_editable_overrides');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  private savePriceEditableState(
    id: number | string | undefined,
    code: string | undefined,
    editable: boolean
  ): void {
    try {
      const map = this.getPriceEditableMap();
      if (id != null && id !== '') {
        map[String(id)] = editable;
      }
      if (code) {
        map[String(code).trim().toLowerCase()] = editable;
      }
      localStorage.setItem(
        'store_product_price_editable_overrides',
        JSON.stringify(map)
      );
    } catch (err) {
      console.error('Error saving price editable override', err);
    }
  }

  isProductPriceEditable(product: Product): boolean {
    if (!product) return false;
    const map = this.getPriceEditableMap();
    const idKey = String(product.id);
    const codeKey = product.product_code
      ? String(product.product_code).trim().toLowerCase()
      : '';

    if (idKey && map[idKey] !== undefined) {
      return !!map[idKey];
    }
    if (codeKey && map[codeKey] !== undefined) {
      return !!map[codeKey];
    }
    return !!(
      product.is_price_editable === 1 ||
      product.is_price_editable === true ||
      (product.is_price_editable as any) === '1' ||
      (product.is_price_editable as any) === 'Y'
    );
  }

  private mergePriceEditable(products: Product[]): Product[] {
    const map = this.getPriceEditableMap();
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
          (p.is_price_editable as any) === '1' ||
          (p.is_price_editable as any) === 'Y'
        );
      }

      return {
        ...p,
        is_price_editable: isEditable ? 1 : 0,
      };
    });
  }

  /* ===================================================
     TRACK BY (FAST TABLE)
  =================================================== */
  trackByProductId(
    index: number,
    item: Product
  ): number | undefined {
    return item.id;
  }

  joinNames(list: NamedRef[] | undefined, key: 'author_name' | 'publisher_name'): string {
    return (list || []).map((item) => item[key]).filter(Boolean).join(', ');
  }

  /* ===================================================
     CSV EXPORT (bulk)
  =================================================== */
  exportCsv(): void {
    const rows = this.dataSource.filteredData;

    if (!rows.length) return;

    const headers = [
      'Product Code',
      'Product Name',
      'Regional Name',
      'Category',
      'Supplier',
      'Unit',
      'Min Qty',
      'Max Qty',
      'Stock Qty',
      'Cost Price',
      'Selling Price',
      'SL MRP',
      'RL MRP',
      'GST %',
      'HSN Code',
      'Sale Item',
      'Authors',
      'Publishers',
      'Created By',
    ];

    const csvEscape = (value: any): string => {
      const str = value === null || value === undefined ? '' : String(value);
      return `"${str.replace(/"/g, '""')}"`;
    };

    const lines = rows.map((p) =>
      [
        p.product_code,
        p.product_name,
        p.product_nameml,
        p.category,
        p.supplier_name || 'Default Supplier',
        p.unit,
        p.min_qty,
        p.max_qty,
        p.current_stock ?? 0,
        p.cost_price,
        p.selling_price,
        p.SL_MRP ?? 0,
        p.mrp ?? 0,
        p.gst_percent,
        p.hsn_code,
        p.sale_item,
        this.joinNames(p.authors, 'author_name'),
        this.joinNames(p.publishers, 'publisher_name'),
        p.created_by_name,
      ]
        .map(csvEscape)
        .join(',')
    );

    const csvContent = [headers.map(csvEscape).join(','), ...lines].join('\r\n');
    const blob = new Blob(['﻿' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `products-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();

    URL.revokeObjectURL(url);
  }

  /* ===================================================
     FULL REPORT (active + inactive) - PDF / Excel
  =================================================== */
  private readonly reportHeaders = [
    'Code', 'Name', 'Regional Name', 'Category', 'Supplier', 'Unit',
    'Min Qty', 'Max Qty', 'Stock Qty', 'Cost', 'Selling', 'SL MRP', 'RL MRP', 'GST %',
    'HSN', 'Sale Item', 'Authors', 'Publishers', 'Status', 'Created By',
  ];

  private reportRow(p: Product): (string | number)[] {
    return [
      p.product_code,
      p.product_name,
      p.product_nameml,
      p.category as any,
      p.supplier_name || 'Default Supplier',
      p.unit,
      p.min_qty,
      p.max_qty,
      p.current_stock ?? 0,
      p.cost_price,
      p.selling_price,
      p.SL_MRP ?? 0,
      p.mrp ?? 0,
      p.gst_percent,
      p.hsn_code || '',
      p.sale_item === 'Y' ? 'Yes' : 'No',
      this.joinNames(p.authors, 'author_name'),
      this.joinNames(p.publishers, 'publisher_name'),
      p.is_active ? 'Active' : 'Inactive',
      p.created_by_name || '',
    ];
  }

  private fetchReport(onLoaded: (products: Product[]) => void): void {
    if (this.exportingReport) return;

    this.exportingReport = true;
    this.masterService
      .getProductsReport()
      .pipe(takeUntil(this.destroy$), finalize(() => (this.exportingReport = false)))
      .subscribe({
        next: (products) => onLoaded(this.sortProductsByCode(products)),
        error: (err) => console.error(err),
      });
  }

  exportPdfReport(): void {
    this.fetchReport((products) => {
      if (!products.length) return;

      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

      doc.setFontSize(12);
      doc.text('Product Report (Active + Inactive)', 40, 30);

      autoTable(doc, {
        startY: 45,
        head: [this.reportHeaders],
        body: products.map((p) => this.reportRow(p)),
        styles: { fontSize: 6, cellPadding: 2 },
        headStyles: { fillColor: [216, 142, 37] },
        margin: { left: 20, right: 20 },
      });

      doc.save(`products-report-${new Date().toISOString().slice(0, 10)}.pdf`);
    });
  }

  exportExcelReport(): void {
    this.fetchReport((products) => {
      if (!products.length) return;

      const rows = products.map((p) => {
        const row = this.reportRow(p);
        return this.reportHeaders.reduce((acc, header, i) => {
          acc[header] = row[i];
          return acc;
        }, {} as Record<string, string | number>);
      });

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Products');
      XLSX.writeFile(wb, `products-report-${new Date().toISOString().slice(0, 10)}.xlsx`);
    });
  }

  pricesTouched(): boolean {
    return (
      !!this.f['cost_price'].touched ||
      !!this.f['selling_price'].touched ||
      !!this.f['SL_MRP'].touched ||
      !!this.f['mrp'].touched
    );
  }

  /* ===================================================
     VALIDATORS
  =================================================== */
  private priceValidator(
    group: AbstractControl
  ): ValidationErrors | null {
    const cost = Number(group.get('cost_price')?.value || 0);
    const retailMrp = Number(group.get('mrp')?.value || 0);
    const selling = Number(group.get('selling_price')?.value || 0);

    const errors: any = {};

    if (cost > selling) {
      errors.costGreaterThanSelling = true;
    }
    if (cost > retailMrp) {
      errors.costGreaterThanRetailMrp = true;
    }
    if (selling > retailMrp) {
      errors.sellingExceedsRetailMrp = true;
    }

    return Object.keys(errors).length ? errors : null;
  }

  private qtyValidator(group: AbstractControl): ValidationErrors | null {
    const min = Number(group.get('min_qty')?.value || 0);
    const max = Number(group.get('max_qty')?.value || 0);

    if (max > 0 && min > max) {
      return { minQtyGreaterThanMax: true };
    }
    return null;
  }

  /* ===================================================
     GETTERS
  =================================================== */
  get f() {
    return this.productForm.controls;
  }
}
