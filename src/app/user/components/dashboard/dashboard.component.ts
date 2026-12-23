import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AuthService } from 'src/app/services/auth-service/auth.service';
import { Router } from '@angular/router';
import { UserStorageService } from 'src/app/services/storage/user-storage.service';
import { faTrashCan } from '@fortawesome/free-regular-svg-icons';
import { faPencil, faArrowLeft, faCartFlatbed, faCircleInfo, faChevronDown, faChevronUp } from '@fortawesome/free-solid-svg-icons';
import { CommonModule } from '@angular/common'; 
import { SearchBarComponent } from '../../../shared/search-bar/search-bar.component';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { FilterButtonComponent } from 'src/app/shared/filter-button/filter-button.component';
import { ConfirmDeleteModalComponent } from 'src/app/shared/confirm-delete-modal/confirm-delete-modal.component';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { DebouncedSearch } from 'src/app/shared/utils/debounced-search';
import { ScrollThrottle } from 'src/app/shared/utils/scroll-throttle';
import { RequestCacheService } from 'src/app/services/cache/request-cache.service';
import { LoadingSpinnerComponent } from 'src/app/shared/loading-spinner/loading-spinner.component';
import { CollapsibleHeaderDirective } from 'src/app/shared/collapsible-header/collapsible-header.directive';
@Component({
  selector: 'app-dashboard',
  standalone: true,           
  imports: [
    CommonModule,             
    SearchBarComponent, 
    FilterButtonComponent,   
    ConfirmDeleteModalComponent,     
    FontAwesomeModule,
    LoadingSpinnerComponent,
    CollapsibleHeaderDirective
  ],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss']
})
export class DashboardComponent implements OnInit, OnDestroy {
  faTrashCan = faTrashCan;
  faPencil = faPencil;
  faArrowLeft = faArrowLeft;
  faCartFlatbed = faCartFlatbed;
  faCircleInfo = faCircleInfo;
  faChevronDown = faChevronDown;
  faChevronUp = faChevronUp;
  stock: any[] = [];
  isSearchActive: boolean = false;
  currentPage: number = 0;
  totalPages: number = 0;
  totalElements: number = 0;
  pageSize: number = 10;
  initialLoadComplete = false;
  isLoading: boolean = true;
  isSuggestionLoading: boolean = false;
  isLastPage: boolean = false;
  userId!: any;
  expandedIndex: number | null = null;
  sortColumn: string | null = 'expiryDate';
  sortDirection: 'asc' | 'desc' = 'asc';
  
  showLogModal = false;
  isLoadingLogs = false;
  currentStockLogs: any[] = [];
  searchText: string = '';
  suggestions: any[] = [];
  showDeleteModal = false;
  stockToDeleteId: number | null = null;
  details: any = {};
  totalInventoryValue: number = 0;
  expiredInventoryValue: number = 0;
  isLoadingInventoryValue: boolean = true;
  isRefreshingInventoryValue: boolean = false;
  showingExpired: boolean = false;
  private searchSubject = new Subject<string>();
  private subscriptions: Subscription[] = [];
  private scrollThrottleTimeout: any = null;

  private debouncedSearch = new DebouncedSearch(text => this.performSuggestionSearch(text), 250);
  private scrollThrottle = new ScrollThrottle(() => this.checkScrollPosition(), 150);

  get filterColumns() {
    const base = [
      { label: 'Product Name', value: 'product.name' },
      { label: 'Packing', value: 'product.packing' },
      { label: 'HSN', value: 'product.HSN' },
      { label: 'Batch No.', value: 'batchNo' },
      { label: 'Expiry Date', value: 'expiryDate' },
      { label: 'Quantity', value: 'quantity' },
      { label: 'MRP', value: 'product.MRP' },
    ];

    if (this.details?.taxMode === 'IGST') {
      base.push({ label: 'IGST', value: 'product.CGST' });
    } else {
      base.push({ label: 'CGST', value: 'product.CGST' });
      base.push({ label: 'SGST', value: 'product.SGST' });
    }

    return base;
  }

  constructor(
    private authService: AuthService,
    private userStorageService: UserStorageService,
    private router: Router,
    private sanitizer: DomSanitizer,
    private requestCache: RequestCacheService
  ) { }

  ngOnInit() {
    this.userId = UserStorageService.getUserId();
    const detailsCacheKey = `details:${this.userId}`;
    const cachedDetails = this.requestCache.get(detailsCacheKey);
    if (cachedDetails) {
      this.details = cachedDetails;
    } else {
      this.authService.getDetailsByUserId(this.userId).subscribe(
        (response: any) => {
          this.details = response || {};
          this.requestCache.set(detailsCacheKey, this.details);
        }
      );
    }
    this.loadInitialData();
    this.loadInventoryValue();
  }

  ngOnDestroy(): void {
    this.debouncedSearch.destroy();
    this.scrollThrottle.destroy();
  }

  
  loadInventoryValue(isRefresh: boolean = false) {
    const cacheKey = `inventory-value:${this.userId}`;

    if (!isRefresh) {
      const cached = this.requestCache.get(cacheKey);
      if (cached !== null) {
        this.totalInventoryValue = cached.activeValue;
        this.expiredInventoryValue = cached.expiredValue;
        if (this.expiredInventoryValue <= 0) this.showingExpired = false;
        this.isLoadingInventoryValue = false;
        return;
      }
    }

    if (isRefresh) {
      this.isRefreshingInventoryValue = true;
    } else {
      this.isLoadingInventoryValue = true;
    }

    this.authService.getInventoryValue(this.userId).subscribe({
      next: (value: any) => {
        this.totalInventoryValue = value.activeValue;
        this.expiredInventoryValue = value.expiredValue;
        if (this.expiredInventoryValue <= 0) this.showingExpired = false;
        this.requestCache.set(cacheKey, value);
        this.isLoadingInventoryValue = false;
        this.isRefreshingInventoryValue = false;
      },
      error: () => {
        this.totalInventoryValue = 0;
        this.expiredInventoryValue = 0;
        this.showingExpired = false;
        this.isLoadingInventoryValue = false;
        this.isRefreshingInventoryValue = false;
      }
    });
  }

  toggleInventoryChip(): void {
    if (this.expiredInventoryValue > 0) {
      this.showingExpired = !this.showingExpired;
    }
  }

  get isInitialEmpty(): boolean {
    return !this.isLoading && this.stock.length === 0 && !this.isSearchActive;
  }

  toggleCard(index: number): void {
    this.expandedIndex = this.expandedIndex === index ? null : index;
  }

  collapseAll(): void {
    this.expandedIndex = null;
  }

  loadData(page: number = 0, append: boolean = false) {
    this.isLoading = true;
    if (!append && page === 0) {
      this.stock = [];
    }
    const searchRequest = {
      page: page,
      size: this.pageSize,
      sortBy: this.sortColumn || 'id', 
      direction: this.sortDirection,
      searchText: this.searchText,   
      filters: { "user.id": this.userId.toString() }
    };

    const cacheKey = `stock:${this.userId}:${JSON.stringify(searchRequest)}`;
    const cached = this.requestCache.get(cacheKey);
    if (cached) {
      this.applyStockPage(cached, append);
      return;
    }

    this.authService.searchStock(searchRequest).subscribe({
    next: (data: any) => {
      this.requestCache.set(cacheKey, data);
      this.applyStockPage(data, append);
    },
    error: (err) => {
      console.error(err);
      this.initialLoadComplete = true;
      this.isLoading = false;
    }
  });
}

private applyStockPage(data: any, append: boolean): void {
  this.totalPages = data.totalPages;
  this.isLastPage = data.last;
  this.currentPage = data.number;
  this.totalElements = data.totalElements;
  this.stock = append ? [...this.stock, ...data.content] : data.content;
  this.initialLoadComplete = true;
  this.isLoading = false;
  this.suggestions = [];
}

  handleTyping(text: string) {
    if (text.length > 1) {
      this.isSuggestionLoading = true;
      this.debouncedSearch.next(text);
    } else {
      this.suggestions = [];
      this.isSuggestionLoading = false;
    }
  }

  private performSuggestionSearch(text: string) {
    const req = { searchText: text, size: 5, filters: { "user.id": this.userId.toString() } };
    this.authService.searchStock(req).subscribe({
      next: (data) => { this.suggestions = data.content; this.isSuggestionLoading = false; },
      error: () => { this.suggestions = []; this.isSuggestionLoading = false; }
    });
  }

  handleSearch(eventData: any) {
    this.currentPage = 0;
    if (typeof eventData === 'string') {
      this.searchText = eventData;
    } else {
      this.searchText = eventData.product.name;
    }
    this.isSearchActive = this.searchText.trim().length > 0;
    this.isLoading = true;
    this.loadData(0, false);
  }

  loadInitialData() {
    this.currentPage = 0;
    this.stock = [];
    this.isLastPage = false;
    this.loadData(0, false);
  }

  handleFilterSort(event: { sortBy: string | null, direction: 'asc' | 'desc' }) {
    this.sortColumn = event.sortBy;
    this.sortDirection = event.direction;
    this.loadInitialData(); 
  }

  onDoubleClickSort(column: string) {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      this.sortDirection = 'asc';
    }
    this.loadInitialData();
  }

  goToPage(page: number) {
    if (page >= 0 && page < this.totalPages && page !== this.currentPage) {
      this.loadData(page, false);
      window.scrollTo(0, 0);
    }
  }

  getVisiblePages(): number[] {
    const pages = [];
    let start = Math.max(0, this.currentPage - 1);
    let end = Math.min(this.totalPages - 1, start + 2);
    
    if (end - start < 2) {
      start = Math.max(0, end - 2);
    }
    
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    return pages;
  }

  @HostListener('window:scroll', [])
  onWindowScroll() {
    this.scrollThrottle.trigger();
  }

  private checkScrollPosition() {
    if (window.innerWidth < 768 && !this.isLastPage && !this.isLoading) {
      const pos = (document.documentElement.scrollTop || document.body.scrollTop) + document.documentElement.offsetHeight;
      if (pos > document.documentElement.scrollHeight - 100) {
        this.loadData(this.currentPage + 1, true);
      }
    }
  }

  resetView() {
    this.sortColumn = 'expiryDate';
    this.sortDirection = 'asc';
    this.searchText = '';
    this.isSearchActive = false;
    this.isLoading = true;
    this.loadInitialData(); 
  }

  edit(stockId: number) {
    this.router.navigate(['user/stock/edit', stockId]);
  }

  openDeleteModal(stockId: number) {
    this.stockToDeleteId = stockId;
    this.showDeleteModal = true;
    document.body.classList.add('modal-open');
  }

  closeDeleteModal() {
    this.showDeleteModal = false;
    this.stockToDeleteId = null;
    document.body.classList.remove('modal-open');
  }

  deleteStock() {
    if (!this.stockToDeleteId) return;

    this.authService.deleteStock(this.stockToDeleteId).subscribe({
      next: () => {
        this.stock = this.stock.filter(s => s.id !== this.stockToDeleteId);
        this.requestCache.invalidateMany(['stock:', 'inventory-value:']); 
        this.closeDeleteModal();
        this.loadInventoryValue(true);
      },
      error: () => {
        alert('Failed to delete stock');
        this.closeDeleteModal();
      }
    });
  }

  // Batches expiring within this many days (and not expired yet) are flagged to sell first
  private readonly NEAR_EXPIRY_DAYS = 90;

  isNearExpiry(dateString: string, quantity?: number): boolean {
    if (!dateString || this.isExpired(dateString)) return false;
    if (quantity !== undefined && quantity <= 0) return false;
    const expiryDate = new Date(dateString);
    const limit = new Date();
    limit.setHours(0, 0, 0, 0);
    limit.setDate(limit.getDate() + this.NEAR_EXPIRY_DAYS);
    return expiryDate <= limit;
  }

  isExpired(dateString: string): boolean {
    if (!dateString) return false;
    const expiryDate = new Date(dateString);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return expiryDate < today;
  }

  getSafeHtml(html: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  // 4. Update your click handler to use .closest() for bulletproof element matching
  handleLogClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    const billLink = target.closest('.bill-link');

    if (billLink) {
      const billId = billLink.getAttribute('data-bill-id');
      if (billId) {
        this.openBill(billId);
      }
    }
  }

  openBill(billId: any): void {
    this.userStorageService.saveBillId(billId);
    this.router.navigate(['user/bill-preview']);
  }

  openLogModal(stockId: number, event?: Event) {
    if (event) event.stopPropagation(); // Prevents grid/row expansion behaviors
    
    this.showLogModal = true;
    this.isLoadingLogs = true;
    document.body.classList.add('modal-open');

    this.authService.getStockHistory(stockId).subscribe({
      next: (logs: any[]) => {
        this.currentStockLogs = logs || [];
        this.isLoadingLogs = false;
      },
      error: (err) => {
        console.error('Failed to fetch stock timeline history tracking:', err);
        this.currentStockLogs = [];
        this.isLoadingLogs = false;
      }
    });
  }

  closeLogModal() {
    this.showLogModal = false;
    this.currentStockLogs = [];
    document.body.classList.remove('modal-open');
  }
}