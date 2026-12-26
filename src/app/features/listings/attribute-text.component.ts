import { Component, computed, input, output } from "@angular/core";
import { FormsModule } from "@angular/forms";

interface TextValue {
  value: string;
  language_tag?: string;
  marketplace_id?: string;
}

@Component({
  selector: "app-attribute-text",
  imports: [FormsModule],
  template: `
    @for (entry of values(); track $index; let i = $index) {
      <label class="form-field mb-3">
        {{ name() }} text {{ entry.language_tag || "" }}
        <textarea
          rows="2"
          [ngModel]="entry.value"
          (ngModelChange)="update(i, $event)"
        ></textarea>
      </label>
    }
  `,
})
export class AttributeTextComponent {
  readonly name = input.required<string>();
  readonly json = input.required<string>();
  readonly edited = output<string>();
  // Only expose plain text entries here. Retain Amazon's language, marketplace and other qualifiers.
  readonly values = computed<TextValue[]>(() => {
    try {
      const entries = JSON.parse(this.json());
      return Array.isArray(entries) &&
        entries.every((entry) => typeof entry?.value === "string")
        ? entries
        : [];
    } catch {
      return [];
    }
  });

  update(index: number, value: string) {
    const entries = this.values().map((entry, i) =>
      i === index ? { ...entry, value } : entry,
    );
    this.edited.emit(JSON.stringify(entries, null, 2));
  }
}
