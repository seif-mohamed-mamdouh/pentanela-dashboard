import { Routes } from "@angular/router";
import { authGuard, adminGuard } from "./core/auth/auth.guard";
import { ShellComponent } from "./layout/shell.component";
const records = () =>
  import("./features/records/records.component").then(
    (c) => c.RecordsComponent,
  );
export const routes: Routes = [
  {
    path: "login",
    title: "Sign in | Pentanela",
    loadComponent: () =>
      import("./features/auth/login.component").then((c) => c.LoginComponent),
  },
  {
    path: "",
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: "", pathMatch: "full", redirectTo: "dashboard" },
      {
        path: "dashboard",
        title: "Overview | Pentanela",
        loadComponent: () =>
          import("./features/dashboard/dashboard.component").then(
            (c) => c.DashboardComponent,
          ),
      },
      {
        path: "vendor-accounts",
        canActivate: [adminGuard],
        title: "Vendor accounts | Pentanela",
        loadComponent: () =>
          import("./features/vendor-accounts/vendor-accounts.component").then(
            (c) => c.VendorAccountsComponent,
          ),
      },
      {
        path: "integration",
        canActivate: [adminGuard],
        title: "Amazon connection | Pentanela",
        loadComponent: () =>
          import("./features/integration/integration.component").then(
            (c) => c.IntegrationComponent,
          ),
      },
      {
        path: "products",
        title: "Products | Pentanela",
        loadComponent: records,
        data: {
          kind: "products",
          title: "Products",
          description:
            "Your catalog, organized by account and ready for a closer look.",
        },
      },
      {
        path: "listings",
        title: "Amazon listings | Pentanela",
        canActivate: [adminGuard],
        loadComponent: () =>
          import("./features/listings/listings.component").then(
            (c) => c.ListingsComponent,
          ),
      },
      {
        path: "asin-imports",
        children: [
          {
            path: "",
            title: "ASIN imports | Pentanela",
            loadComponent: () =>
              import("./features/catalog-import/catalog-import.component").then(
                (c) => c.CatalogImportComponent,
              ),
          },
          {
            path: ":jobId",
            title: "ASIN import results | Pentanela",
            loadComponent: () =>
              import("./features/catalog-import/catalog-import-job.component").then(
                (c) => c.CatalogImportJobComponent,
              ),
          },
        ],
      },
      {
        path: "purchase-orders",
        title: "Purchase orders | Pentanela",
        loadComponent: records,
        data: {
          kind: "orders",
          title: "Purchase orders",
          description:
            "Sync Amazon purchase orders and track line acknowledgments.",
        },
      },
      {
        path: "inventory",
        title: "Inventory comparison | Pentanela",
        loadComponent: () =>
          import("./features/inventory/inventory.component").then(
            (c) => c.InventoryComponent,
          ),
      },
      {
        path: "sales-alerts",
        title: "Selling price alerts | Pentanela",
        loadComponent: () =>
          import("./features/sales-alerts/sales-alerts.component").then(
            (c) => c.SalesAlertsComponent,
          ),
      },
      {
        path: "my-account",
        title: "My account | Pentanela",
        loadComponent: () =>
          import("./features/auth/my-account.component").then(
            (c) => c.MyAccountComponent,
          ),
      },
      {
        path: "bulk-invoices",
        title: "Bulk invoices | Pentanela",
        loadComponent: () =>
          import("./features/bulk-invoices/invoices.component").then(
            (c) => c.InvoicesComponent,
          ),
      },
      {
        path: "bulk-invoices/:submissionId",
        title: "Invoice submission | Pentanela",
        loadComponent: () =>
          import("./features/bulk-invoices/submission.component").then(
            (c) => c.SubmissionComponent,
          ),
      },
      {
        path: "bulk-upload",
        title: "Bulk uploads | Pentanela",
        loadComponent: records,
        data: {
          kind: "batches",
          title: "Bulk uploads",
          description:
            "Submit product batches and review item results for each account.",
        },
      },
      {
        path: "employees",
        title: "Team members | Pentanela",
        canActivate: [adminGuard],
        loadComponent: records,
        data: {
          kind: "team",
          title: "Team members",
          description: "The people who keep your business moving.",
        },
      },
    ],
  },
  { path: "**", redirectTo: "dashboard" },
];
