import { ChangeDetectorRef, Component, Inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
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
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { finalize, forkJoin, of, Subject, takeUntil } from 'rxjs';
import { MasterService } from '../../../core/services/masters/master.service';
import { SettingstoreService } from '../../../core/services/setting/settingstore.service';
import { SnackbarService } from '../../../core/services/ui/snackbar.service';
import { NumbersOnlyDirective } from '../../directives/numbers-only.directive';
import { Category } from '../../../features/masters/models/category.model';
import { NamedRef, Product, ProductPayload } from '../../../features/masters/models/product.model';
import { getNextNumericCode } from '../../../core/utils/code.util';

export interface QuickAddProductDialogData {
  supplierId?: number | null;
  suppliers?: any[];
  products?: Product[];
}

export interface QuickAddProductDialogResult {
  saved: boolean;
  productId?: number;
  productCode?: string;
  productName?: string;
  supplierId?: number | null;
}

@Component({
  selector: 'app-quick-add-product-dialog',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    MatDialogModule,
    NumbersOnlyDirective,
  ],
  templateUrl: './quick-add-product-dialog.component.html',
  styleUrl: './quick-add-product-dialog.component.css',
})
export class QuickAddProductDialogComponent implements OnInit, OnDestroy {
  productForm!: FormGroup;
  categories: Category[] = [];
  suppliers: any[] = [];
  authors: any[] = [];
  publishers: any[] = [];

  selectedAuthors: NamedRef[] = [];
  selectedPublishers: NamedRef[] = [];
  pickedAuthorId: number | null = null;
  pickedPublisherId: number | null = null;

  loadingMasters = false;
  saving = false;
  submitted = false;
  isBookstore = false;

  private destroy$ = new Subject<void>();

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: QuickAddProductDialogData | null,
    private dialogRef: MatDialogRef<QuickAddProductDialogComponent, QuickAddProductDialogResult | null>,
    private fb: FormBuilder,
    private masterService: MasterService,
    private settingsStore: SettingstoreService,
    private snackbar: SnackbarService,
    private cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this.createForm();
    this.loadMasters();

    this.settingsStore.settings$
      .pipe(takeUntil(this.destroy$))
      .subscribe((settings) => {
        this.isBookstore = !!settings?.is_bookstore;
        this.productForm.get('author_ids')?.updateValueAndValidity();
        this.productForm.get('publisher_ids')?.updateValueAndValidity();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private requiredForBookstore = (): ValidatorFn => (control: AbstractControl): ValidationErrors | null => {
    const value: number[] = control.value || [];
    return this.isBookstore && value.length === 0 ? { required: true } : null;
  };

  private createForm(): void {
    const defaultSupplierId = this.data?.supplierId ? Number(this.data.supplierId) : null;

    this.productForm = this.fb.group(
      {
        product_code: ['', Validators.required],
        product_name: ['', Validators.required],
        product_nameml: [''],

        unit: ['', Validators.required],
        category: ['', Validators.required],
        supplier_id: [defaultSupplierId],
        hsn_code: [''],

        min_qty: [0, [Validators.min(0)]],
        max_qty: [0, [Validators.min(0)]],

        cost_price: [0, Validators.required],
        SL_MRP: [0, [Validators.min(0)]],
        mrp: [0, Validators.required],
        selling_price: [0, Validators.required],

        gst_percent: [0, [Validators.min(0), Validators.max(100)]],

        sale_item: ['', Validators.required],
        is_price_editable: [false],

        author_ids: [[] as number[], [this.requiredForBookstore()]],
        publisher_ids: [[] as number[], [this.requiredForBookstore()]],
      },
      { validators: [this.priceValidator, this.qtyValidator] },
    );
  }

  private loadMasters(): void {
    this.loadingMasters = true;

    const existingProducts = this.data?.products || [];
    if (this.data?.suppliers?.length) {
      this.suppliers = this.data.suppliers;
    }

    forkJoin({
      categories: this.masterService.getCategories(),
      suppliers: this.data?.suppliers?.length ? of(this.data.suppliers) : this.masterService.getSuppliers(),
      authors: this.masterService.getAll(),
      publishers: this.masterService.getPublishers(),
      products: existingProducts.length ? of(existingProducts) : this.masterService.getProducts(),
    })
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.loadingMasters = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res: any) => {
          this.categories = res.categories || [];
          this.suppliers = res.suppliers || [];
          this.authors = res.authors || [];
          this.publishers = res.publishers || [];
          this.setNextProductCode(res.products || []);
          this.cdr.markForCheck();
        },
        error: (err) => {
          console.error('Failed loading product master dropdowns', err);
          this.setNextProductCode(existingProducts);
        },
      });
  }

  private setNextProductCode(productsList: Product[]): void {
    const fallback = getNextNumericCode(productsList, 'product_code');
    if (!this.productForm.get('product_code')?.value) {
      this.productForm.patchValue({ product_code: fallback });
    }

    this.masterService
      .getNextProductCode()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          if (res?.next_code) {
            this.productForm.patchValue({ product_code: res.next_code });
          }
        },
        error: () => {
          this.productForm.patchValue({ product_code: fallback });
        },
      });
  }

  /* ===================================================
     AUTHOR / PUBLISHER MULTI-SELECT (BOOKSTORE)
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
     SAVE / CANCEL / CLOSE
  =================================================== */
  saveProduct(): void {
    this.submitted = true;

    if (this.productForm.invalid) {
      this.productForm.markAllAsTouched();
      return;
    }

    if (this.saving) return;

    const raw = this.productForm.getRawValue();
    const isPriceEditable = !!raw.is_price_editable;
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

    this.masterService
      .addProduct(payload)
      .pipe(
        takeUntil(this.destroy$),
        finalize(() => {
          this.saving = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res: any) => {
          const savedId = res?.id || res?.data?.id;
          this.savePriceEditableState(savedId, prodCode, isPriceEditable);
          this.snackbar.success(res?.message || 'Product created successfully');
          this.dialogRef.close({
            saved: true,
            productId: savedId,
            productCode: prodCode,
            productName: payload.product_name,
            supplierId: payload.supplier_id ?? null,
          });
        },
        error: (err) => {
          console.error('Failed creating product from purchase dialog', err);
        },
      });
  }

  close(): void {
    this.dialogRef.close(null);
  }

  private savePriceEditableState(
    id: number | string | undefined,
    code: string | undefined,
    editable: boolean,
  ): void {
    try {
      const raw = localStorage.getItem('store_product_price_editable_overrides');
      const map: Record<string, boolean> = raw ? JSON.parse(raw) : {};
      if (id != null && id !== '') {
        map[String(id)] = editable;
      }
      if (code) {
        map[String(code).trim().toLowerCase()] = editable;
      }
      localStorage.setItem('store_product_price_editable_overrides', JSON.stringify(map));
    } catch (err) {
      console.error('Error saving price editable override', err);
    }
  }

  /* ===================================================
     VALIDATORS
  =================================================== */
  pricesTouched(): boolean {
    return (
      this.submitted ||
      !!this.f['cost_price'].touched ||
      !!this.f['selling_price'].touched ||
      !!this.f['SL_MRP'].touched ||
      !!this.f['mrp'].touched
    );
  }

  private priceValidator(group: AbstractControl): ValidationErrors | null {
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

  get f() {
    return this.productForm.controls;
  }
}
