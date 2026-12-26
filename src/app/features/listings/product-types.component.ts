import { JsonPipe, KeyValuePipe } from "@angular/common";
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";
import { apiError } from "../../core/utils/api-error";
import {
  DefinitionOptions,
  ListingsApiService,
  ProductDefinition,
  ProductType,
  Requirements,
  requirements,
} from "./listings-api.service";

export interface TypeChoice {
  name: string;
  requirements: Requirements;
  attributes: string[];
}

@Component({
  selector: "app-product-types",
  imports: [FormsModule, JsonPipe, KeyValuePipe],
  templateUrl: "./product-types.component.html",
  styleUrl: "./listings.css",
})
export class ProductTypesComponent implements OnInit {
  readonly accountId = input.required<string>();
  readonly initialType = input("");
  readonly initialRequirements = input<Requirements>("LISTING");
  readonly useLabel = input("Create listing with this type");
  readonly chosen = output<TypeChoice>();
  private readonly api = inject(ListingsApiService);
  private readonly destroy = inject(DestroyRef);
  readonly results = signal<ProductType[] | null>(null);
  readonly definition = signal<ProductDefinition | null>(null);
  readonly busy = signal(false);
  readonly error = signal("");
  readonly requirements = requirements;
  mode: "keywords" | "itemName" = "keywords";
  query = "";
  searchLocale = "";
  typeName = "";
  options: DefinitionOptions = {
    requirements: "LISTING",
    locale: "",
    requirementsEnforced: "ENFORCED",
    parentageLevel: "",
    productTypeVersion: "",
  };

  ngOnInit() {
    this.typeName = this.initialType();
    this.options.requirements = this.initialRequirements();
  }

  search() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set("");
    this.definition.set(null);
    this.results.set(null);
    this.api
      .productTypes(this.accountId(), {
        [this.mode]: this.query.trim(),
        locale: this.options.locale.trim(),
        searchLocale: this.searchLocale.trim(),
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (page) => {
          this.results.set(page.productTypes ?? []);
          this.busy.set(false);
        },
        error: (e) => this.failed(e),
      });
  }

  load(name: string) {
    if (this.busy()) return;
    this.typeName = name.trim().toUpperCase();
    this.error.set("");
    this.definition.set(null);
    if (!/^[A-Z0-9_]{1,100}$/.test(this.typeName)) {
      this.error.set(
        "Enter a product type with letters, numbers or underscores.",
      );
      return;
    }
    this.busy.set(true);
    this.api
      .definition(this.accountId(), this.typeName, {
        ...this.options,
        locale: this.options.locale.trim(),
        productTypeVersion: this.options.productTypeVersion.trim(),
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (data) => {
          this.definition.set({
            ...data,
            productType: data.productType || this.typeName,
          });
          this.busy.set(false);
        },
        error: (e) => this.failed(e),
      });
  }

  choose(data: ProductDefinition) {
    const groups = Object.values(data.propertyGroups ?? {});
    this.chosen.emit({
      name: data.productType,
      requirements: data.requirements || this.options.requirements,
      attributes: groups.flatMap((group) => group.propertyNames ?? []),
    });
  }

  private failed(error: unknown) {
    this.error.set(
      apiError(
        error,
        "Could not load product type information from Amazon. Try again.",
      ),
    );
    this.busy.set(false);
  }
}
