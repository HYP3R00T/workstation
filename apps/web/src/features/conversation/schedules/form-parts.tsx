// The pieces the schedule dialog is laid out with: a labelled field, a group of them, a menu, and one choice out of a few.
import {
  cn,
  Label,
  Segmented,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workstation/ui";
import type { ReactNode } from "react";

export type Choice = { value: string; label: string };

export function Choose({
  id,
  label,
  value,
  items,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  items: readonly Choice[];
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger id={id} aria-label={label} className="h-10 w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Field({
  label,
  htmlFor,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <Label
        htmlFor={htmlFor}
        className="text-xs font-medium text-muted-foreground"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

/** A small heading for a group of fields. */
export function Group({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="flex items-center gap-2 text-sm font-medium [&>svg]:size-4 [&>svg]:text-muted-foreground">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

/** One choice out of a few, as buttons side by side; each has an icon and a short word. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly {
    value: T;
    label: string;
    icon: ReactNode;
    hint?: string;
  }[];
  onChange: (value: T) => void;
}) {
  return (
    <Segmented
      label={label}
      className="w-full *:flex-1"
      value={value}
      options={options}
      onChange={onChange}
    />
  );
}
