import { Component, input } from "@angular/core";
import { ListingIssue } from "./listings-api.service";

@Component({
  selector: "app-listing-issues",
  template: `
    @for (issue of issues(); track $index) {
      <p class="mt-2 text-xs">
        <span
          class="status-tag"
          [class.text-red-800]="issue.severity === 'ERROR'"
          >{{ issue.severity }}</span
        >
        <b> {{ issue.code }}</b> {{ issue.message }}
        @if (issue.attributeNames?.length) {
          <span class="muted">({{ issue.attributeNames.join(", ") }})</span>
        }
      </p>
    }
  `,
})
export class ListingIssuesComponent {
  readonly issues = input<ListingIssue[]>();
}
