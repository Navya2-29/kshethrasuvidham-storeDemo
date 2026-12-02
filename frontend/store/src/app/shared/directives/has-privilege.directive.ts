import {
  Directive,
  effect,
  inject,
  Input,
  TemplateRef,
  ViewContainerRef,
} from '@angular/core';
import {
  AuthStateService,
  PrivilegeAction,
} from '../../core/services/auth/auth-state.service';

@Directive({
  selector: '[appHasPrivilege]',
  standalone: true,
})
export class HasPrivilegeDirective {
  private templateRef = inject(TemplateRef<unknown>);
  private viewContainer = inject(ViewContainerRef);
  private authState = inject(AuthStateService);

  private featureKey?: string;
  private action: PrivilegeAction = 'view';
  private hasView = false;

  @Input()
  set appHasPrivilege(value: string | [string, PrivilegeAction]) {
    if (Array.isArray(value)) {
      this.featureKey = value[0];
      this.action = value[1] || 'view';
    } else {
      this.featureKey = value;
      this.action = 'view';
    }
    this.updateView();
  }

  constructor() {
    effect(() => {
      // Re-run whenever user / privileges / role changes
      this.authState.privileges();
      this.authState.role();
      this.updateView();
    });
  }

  private updateView(): void {
    const allowed = this.authState.hasPrivilege(this.featureKey, this.action);
    if (allowed && !this.hasView) {
      this.viewContainer.createEmbeddedView(this.templateRef);
      this.hasView = true;
    } else if (!allowed && this.hasView) {
      this.viewContainer.clear();
      this.hasView = false;
    }
  }
}
