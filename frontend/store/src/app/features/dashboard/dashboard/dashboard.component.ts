import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MasterService } from '../../../core/services/masters/master.service';

export type DashboardPeriod = 'today' | 'month';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  dashboard: any = {};
  loading = false;
  selectedPeriod: DashboardPeriod = 'month';

  constructor(private dashboardService: MasterService) {}

  ngOnInit(): void {
    this.loadDashboard();
  }

  changePeriod(period: DashboardPeriod): void {
    if (this.selectedPeriod === period && !this.loading) return;
    this.selectedPeriod = period;
    this.loadDashboard();
  }

  loadDashboard(): void {
    this.loading = true;

    this.dashboardService.getDashboard(this.selectedPeriod).subscribe({
      next: (res: any) => {
        this.dashboard = res?.data || {};
        this.loading = false;
      },
      error: (err) => {
        console.error(err);
        this.dashboard = {};
        this.loading = false;
      },
    });
  }
}
