import { DatePipe, JsonPipe, KeyValuePipe } from "@angular/common";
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
import { HttpErrorResponse } from "@angular/common/http";
import { WorkspaceAccount } from "../../core/models/api.models";
import { apiError } from "../../core/utils/api-error";
import { ListingIssuesComponent } from "./listing-issues.component";
import { AttributeTextComponent } from "./attribute-text.component";
import {
  AttributePatch,
  Listing,
  ListingBody,
  ListingReceipt,
  ListingsApiService,
  Requirements,
  requirements,
} from "./listings-api.service";
import { ProductTypesComponent, TypeChoice } from "./product-types.component";

export interface ListingTarget {
  sku?: string;
  locale?: string;
  type?: TypeChoice;
}
interface Change {
  op: AttributePatch["op"];
  name: string;
  json: string;
}
interface Preview {
  sku: string;
  locale: string;
  body: ListingBody;
}
type Mode = "view" | "patch" | "put" | "delete";

function parseJson(text: string, field: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(field + " must contain valid JSON.");
  }
}

function patch(row: Change, i: number): AttributePatch {
  const name = row.name.trim();
  if (!name || name.length > 188 || name.includes("/")) {
    throw new Error(
      "Change " +
        (i + 1) +
        " needs one top-level attribute name without slashes.",
    );
  }
  const change: AttributePatch = { op: row.op, path: "/attributes/" + name };
  if (row.op !== "delete" || row.json.trim())
    change.value = parseJson(row.json, "Value for " + name);
  return change;
}

@Component({
  selector: "app-listing-editor",
  imports: [
    FormsModule,
    DatePipe,
    JsonPipe,
    KeyValuePipe,
    ListingIssuesComponent,
    AttributeTextComponent,
    ProductTypesComponent,
  ],
  templateUrl: "./listing-editor.component.html",
  styleUrl: "./listings.css",
})
export class ListingEditorComponent implements OnInit {
  readonly account = input.required<WorkspaceAccount>();
  readonly target = input.required<ListingTarget>();
  readonly closed = output<boolean>();
  private readonly api = inject(ListingsApiService);
  private readonly destroy = inject(DestroyRef);
  readonly listing = signal<Listing | null>(null);
  readonly receipt = signal<ListingReceipt | null>(null);
  readonly busy = signal(false);
  readonly finding = signal(false);
  readonly error = signal("");
  readonly requirements = requirements;
  mode: Mode = "view";
  sku = "";
  productType = "";
  locale = "";
  requirement: Requirements = "LISTING";
  attributes = "";
  changes: Change[] = [];
  suggestions: string[] = [];
  textName = "";
  textValue = "";
  language = "";
  textError = "";
  preview?: Preview;
  isPreview = false;
  published = false;
  confirming = false;
  private changed = false;

  ngOnInit() {
    const target = this.target();
    this.locale = target.locale ?? "";
    if (target.sku) {
      this.sku = target.sku;
      this.load();
    } else {
      this.edit("put");
      if (target.type) this.choose(target.type);
    }
  }

  load() {
    if (this.busy()) return;
    this.clearResult();
    this.published = false;
    this.listing.set(null);
    this.mode = "view";
    this.busy.set(true);
    this.api
      .item(this.account().id, this.sku, this.locale)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (listing) => {
          this.busy.set(false);
          if (listing.sku !== this.sku) {
            this.error.set(
              "Amazon returned a different SKU. Check the identifier and try again.",
            );
            return;
          }
          this.listing.set(listing);
        },
        error: (e) => this.failed(e),
      });
  }

  edit(mode: Mode, attribute = "") {
    if (this.busy()) return;
    this.mode = mode;
    this.clearResult();
    const item = this.listing();
    this.productType =
      item?.summaries?.[0]?.productType ||
      item?.productTypes?.[0]?.productType ||
      "";
    this.requirement = "LISTING";
    this.attributes = item?.attributes
      ? JSON.stringify(item.attributes, null, 2)
      : "";
    this.changes = [];
    this.suggestions = Object.keys(item?.attributes ?? {});
    this.textName = this.textValue = this.textError = this.language = "";
    if (mode === "patch") this.add(attribute);
  }

  choose(type: TypeChoice) {
    this.productType = type.name;
    this.requirement = type.requirements;
    this.suggestions = [
      ...new Set([
        ...Object.keys(this.listing()?.attributes ?? {}),
        ...type.attributes,
      ]),
    ];
    this.clearResult();
  }

  addText() {
    const name = this.textName.trim();
    this.clearResult();
    this.textError = "";
    if (!name || name.includes("/") || !this.textValue.trim()) {
      this.textError = "Enter a top-level attribute name and a text value.";
      return;
    }
    let current: Record<string, unknown>;
    try {
      current = JSON.parse(this.attributes.trim() || "{}");
    } catch {
      this.textError = "Fix the attributes JSON before adding text.";
      return;
    }
    if (
      !current ||
      typeof current !== "object" ||
      Array.isArray(current) ||
      Object.hasOwn(current, name)
    ) {
      this.textError =
        "Use a new attribute name and a valid attributes object. Edit existing values in the JSON below.";
      return;
    }
    const entry = {
      value: this.textValue,
      language_tag: this.language.trim() || undefined,
      marketplace_id: this.account().marketplaceId || undefined,
    };
    this.attributes = JSON.stringify({ ...current, [name]: [entry] }, null, 2);
    this.textName = this.textValue = "";
  }

  add(name = "") {
    if (this.changes.length >= 100) return;
    const row: Change = { op: "replace", name, json: "" };
    this.changes.push(row);
    this.populate(row);
  }

  populate(row: Change) {
    const attrs = this.listing()?.attributes;
    row.json =
      attrs && Object.hasOwn(attrs, row.name)
        ? JSON.stringify(attrs[row.name], null, 2)
        : "";
    this.clearResult();
  }

  clearResult() {
    this.preview = undefined;
    this.confirming = false;
    this.receipt.set(null);
    this.error.set("");
  }

  private draft(): Preview {
    const productType = this.productType.trim().toUpperCase();
    if (
      !this.sku.trim() ||
      this.sku.length > 100 ||
      /[\x00-\x1f\x7f]/.test(this.sku)
    ) {
      throw new Error("Enter a SKU with up to 100 characters.");
    }
    if (!/^[A-Z0-9_]{1,100}$/.test(productType))
      throw new Error(
        "Enter a product type using letters, numbers or underscores.",
      );
    let body: ListingBody;
    if (this.mode === "patch") {
      if (this.changes.length < 1 || this.changes.length > 100)
        throw new Error("Enter between 1 and 100 changes.");
      body = { productType, patches: this.changes.map(patch) };
    } else {
      if (this.textName.trim() || this.textValue.trim())
        throw new Error(
          "Add or clear the pending text attribute before previewing.",
        );
      const attributes = parseJson(this.attributes, "Attributes");
      if (
        !attributes ||
        typeof attributes !== "object" ||
        Array.isArray(attributes)
      ) {
        throw new Error(
          "Attributes must be a JSON object keyed by attribute name.",
        );
      }
      body = {
        productType,
        requirements: this.requirement,
        attributes: attributes as Record<string, unknown>,
      };
    }
    if (new TextEncoder().encode(JSON.stringify(body)).length > 1024 * 1024)
      throw new Error("The submission exceeds 1 MiB.");
    return { sku: this.sku, locale: this.locale.trim(), body };
  }

  submit(validate: boolean) {
    if (this.busy() || this.published || !["put", "patch"].includes(this.mode))
      return;
    let draft: Preview;
    try {
      draft = this.draft();
      if (
        !validate &&
        (!this.confirming ||
          JSON.stringify(this.preview) !== JSON.stringify(draft))
      ) {
        throw new Error("Preview the current changes before publishing.");
      }
    } catch (e) {
      this.clearResult();
      this.error.set((e as Error).message);
      return;
    }
    this.clearResult();
    this.busy.set(true);
    this.isPreview = validate;
    this.api
      .submit(this.account().id, draft.sku, draft.locale, draft.body, validate)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (response) => this.result(response, validate ? draft : undefined),
        error: (e) => this.failed(e, !validate),
      });
  }

  remove() {
    if (
      this.busy() ||
      this.published ||
      this.mode !== "delete" ||
      this.listing()?.sku !== this.sku
    )
      return;
    this.clearResult();
    this.isPreview = false;
    this.busy.set(true);
    this.api
      .remove(this.account().id, this.sku, this.locale)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (response) => this.result(response),
        error: (e) => this.failed(e, true),
      });
  }

  private result(receipt: ListingReceipt, draft?: Preview) {
    this.busy.set(false);
    this.receipt.set(receipt);
    const accepted =
      (receipt?.status === "ACCEPTED" ||
        (!!draft && receipt?.status === "VALID")) &&
      !receipt.issues?.some((issue) => issue.severity === "ERROR") &&
      (!receipt.sku || receipt.sku === this.sku);
    if (accepted && draft) this.preview = draft;
    else if (accepted) this.published = this.changed = true;
    else
      this.error.set(
        draft
          ? "Amazon did not validate this draft. Review the issues before previewing again."
          : "Amazon did not confirm acceptance. Review the response and check the SKU before trying again.",
      );
  }

  private failed(error: unknown, live = false) {
    this.busy.set(false);
    const uncertain =
      live &&
      error instanceof HttpErrorResponse &&
      (!error.status || error.status >= 500);
    this.error.set(
      uncertain
        ? "The submission outcome is unknown. Check this SKU on Amazon before submitting again."
        : apiError(error, "The Amazon listing request failed. Try again."),
    );
  }

  close() {
    if (!this.busy()) this.closed.emit(this.changed);
  }
}
