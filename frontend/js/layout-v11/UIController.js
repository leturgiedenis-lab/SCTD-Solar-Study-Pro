export class UIController {
  constructor(options) {
    this.installClientNavigation = options?.installClientNavigation || (() => false);
    this.installClientFormNavigation = options?.installClientFormNavigation || (() => {});
    this.installApplicationStepNavigation = options?.installApplicationStepNavigation || (() => {});
    this.showApplicationPage = options?.showApplicationPage || (() => false);
    this.getInitialPageId = options?.getInitialPageId || (() => "client-page");
    this.onInitialized = options?.onInitialized || (() => {});
  }

  initializeApplicationNavigation() {
    this.installClientNavigation();
    this.installClientFormNavigation();
    this.installApplicationStepNavigation();

    const initialPage = this.getInitialPageId();
    this.showApplicationPage(initialPage);
    this.onInitialized(initialPage);
  }
}
