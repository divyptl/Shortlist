"use client";

import * as React from "react";
import * as Radix from "radix-ui";
import { AlertCircle, Check, ChevronDown, LoaderCircle } from "lucide-react";

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  size?: "sm" | "md";
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", className = "", type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`ui-button ui-button-${variant} ui-button-${size} ${className}`.trim()}
      {...props}
    />
  );
});

export function Field({
  label,
  hint,
  error,
  id,
  className = "",
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  id?: string;
  className?: string;
  children: React.ReactElement;
}) {
  const generatedId = React.useId();
  const controlId = id ?? generatedId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const child = React.Children.only(children) as React.ReactElement<Record<string, unknown>>;
  const describedBy = [child.props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;
  const control = React.cloneElement(child, {
    id: child.props.id ?? controlId,
    "aria-invalid": error ? true : child.props["aria-invalid"],
    "aria-describedby": describedBy,
  });

  return (
    <div className={`ui-field ${className}`.trim()}>
      <label className="ui-field-label" htmlFor={controlId}>{label}</label>
      {control}
      {hint && <span className="ui-field-hint" id={hintId}>{hint}</span>}
      {error && (
        <span className="ui-field-error" id={errorId}>
          <AlertCircle aria-hidden="true" />{error}
        </span>
      )}
    </div>
  );
}

export const Dialog = {
  Root: Radix.Dialog.Root,
  Trigger: Radix.Dialog.Trigger,
  Portal: Radix.Dialog.Portal,
  Overlay: React.forwardRef<
    React.ElementRef<typeof Radix.Dialog.Overlay>,
    React.ComponentPropsWithoutRef<typeof Radix.Dialog.Overlay>
  >(function DialogOverlay({ className = "", ...props }, ref) {
    return <Radix.Dialog.Overlay ref={ref} className={`ui-dialog-overlay ${className}`.trim()} {...props} />;
  }),
  Content: React.forwardRef<
    React.ElementRef<typeof Radix.Dialog.Content>,
    React.ComponentPropsWithoutRef<typeof Radix.Dialog.Content>
  >(function DialogContent({ className = "", ...props }, ref) {
    return <Radix.Dialog.Content ref={ref} className={`ui-dialog-content ${className}`.trim()} {...props} />;
  }),
  Title: Radix.Dialog.Title,
  Description: Radix.Dialog.Description,
  Close: Radix.Dialog.Close,
};

export const Menu = {
  Root: Radix.DropdownMenu.Root,
  Trigger: Radix.DropdownMenu.Trigger,
  Portal: Radix.DropdownMenu.Portal,
  Content: React.forwardRef<
    React.ElementRef<typeof Radix.DropdownMenu.Content>,
    React.ComponentPropsWithoutRef<typeof Radix.DropdownMenu.Content>
  >(function MenuContent({ className = "", ...props }, ref) {
    return <Radix.DropdownMenu.Content ref={ref} className={`ui-menu-content ${className}`.trim()} {...props} />;
  }),
  Item: Radix.DropdownMenu.Item,
  CheckboxItem: Radix.DropdownMenu.CheckboxItem,
  RadioGroup: Radix.DropdownMenu.RadioGroup,
  RadioItem: Radix.DropdownMenu.RadioItem,
  Label: Radix.DropdownMenu.Label,
  Separator: Radix.DropdownMenu.Separator,
  Sub: Radix.DropdownMenu.Sub,
  SubTrigger: Radix.DropdownMenu.SubTrigger,
  SubContent: Radix.DropdownMenu.SubContent,
};

export const Popover = {
  Root: Radix.Popover.Root,
  Trigger: Radix.Popover.Trigger,
  Anchor: Radix.Popover.Anchor,
  Portal: Radix.Popover.Portal,
  Content: React.forwardRef<
    React.ElementRef<typeof Radix.Popover.Content>,
    React.ComponentPropsWithoutRef<typeof Radix.Popover.Content>
  >(function PopoverContent({ className = "", ...props }, ref) {
    return <Radix.Popover.Content ref={ref} className={`ui-popover-content ${className}`.trim()} {...props} />;
  }),
  Close: Radix.Popover.Close,
};

export const Select = {
  Root: Radix.Select.Root,
  Group: Radix.Select.Group,
  Value: Radix.Select.Value,
  Trigger: React.forwardRef<
    React.ElementRef<typeof Radix.Select.Trigger>,
    React.ComponentPropsWithoutRef<typeof Radix.Select.Trigger>
  >(function SelectTrigger({ className = "", children, ...props }, ref) {
    return (
      <Radix.Select.Trigger ref={ref} className={`ui-select-trigger ${className}`.trim()} {...props}>
        {children}
      </Radix.Select.Trigger>
    );
  }),
  Icon: Radix.Select.Icon,
  Portal: Radix.Select.Portal,
  Content: React.forwardRef<
    React.ElementRef<typeof Radix.Select.Content>,
    React.ComponentPropsWithoutRef<typeof Radix.Select.Content>
  >(function SelectContent({ className = "", children, ...props }, ref) {
    return (
      <Radix.Select.Content ref={ref} className={`ui-select-content ${className}`.trim()} {...props}>
        {children}
      </Radix.Select.Content>
    );
  }),
  Viewport: Radix.Select.Viewport,
  Item: React.forwardRef<
    React.ElementRef<typeof Radix.Select.Item>,
    React.ComponentPropsWithoutRef<typeof Radix.Select.Item>
  >(function SelectItem({ className = "", children, ...props }, ref) {
    return (
      <Radix.Select.Item ref={ref} className={`ui-select-item ${className}`.trim()} {...props}>
        {children}
      </Radix.Select.Item>
    );
  }),
  ItemText: Radix.Select.ItemText,
  ItemIndicator: Radix.Select.ItemIndicator,
  Label: Radix.Select.Label,
  Separator: Radix.Select.Separator,
  ScrollUpButton: Radix.Select.ScrollUpButton,
  ScrollDownButton: Radix.Select.ScrollDownButton,
};

export function LabeledSelect({
  id,
  label,
  value,
  onValueChange,
  options,
  placeholder = "Select an option",
  disabled,
}: {
  id?: string;
  label: string;
  value?: string;
  onValueChange: (value: string) => void;
  options: Array<{ value: string; label: string; disabled?: boolean }>;
  placeholder?: string;
  disabled?: boolean;
}) {
  const generatedId = React.useId();
  const controlId = id ?? generatedId;

  return (
    <div className="ui-field">
      <label className="ui-field-label" htmlFor={controlId}>{label}</label>
      <Radix.Select.Root value={value} onValueChange={onValueChange} disabled={disabled}>
        <Radix.Select.Trigger id={controlId} className="ui-select-trigger">
          <Radix.Select.Value placeholder={placeholder} />
          <Radix.Select.Icon><ChevronDown aria-hidden="true" /></Radix.Select.Icon>
        </Radix.Select.Trigger>
        <Radix.Select.Portal>
          <Radix.Select.Content className="ui-select-content" position="popper" sideOffset={4}>
            <Radix.Select.Viewport>
              {options.map((option) => (
                <Radix.Select.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  className="ui-select-item"
                >
                  <Radix.Select.ItemText>{option.label}</Radix.Select.ItemText>
                  <Radix.Select.ItemIndicator><Check aria-hidden="true" /></Radix.Select.ItemIndicator>
                </Radix.Select.Item>
              ))}
            </Radix.Select.Viewport>
          </Radix.Select.Content>
        </Radix.Select.Portal>
      </Radix.Select.Root>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  const titleId = React.useId();
  const descriptionId = React.useId();
  return (
    <section className="ui-state ui-empty" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}>
      {icon && <span className="ui-state-icon" aria-hidden="true">{icon}</span>}
      <h2 id={titleId}>{title}</h2>
      {description && <p id={descriptionId}>{description}</p>}
      {action}
    </section>
  );
}

export function LoadingState({ label = "Loading", rows = 4 }: { label?: string; rows?: number }) {
  const statusId = React.useId();
  return (
    <div className="ui-loading" role="status" aria-labelledby={statusId}>
      <span className="ui-sr-only" id={statusId}>{label}</span>
      {Array.from({ length: Math.max(0, rows) }, (_, index) => (
        <div className="ui-skeleton-row" key={index} aria-hidden="true">
          <span /><span /><span />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  description,
  feed,
  lastSuccess,
  onRetry,
}: {
  title?: string;
  description?: string;
  feed?: string;
  lastSuccess?: string;
  onRetry?: () => void;
}) {
  const titleId = React.useId();
  const descriptionId = React.useId();
  return (
    <section className="ui-state ui-error" role="alert" aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}>
      <span className="ui-state-icon" aria-hidden="true"><AlertCircle /></span>
      <h2 id={titleId}>{title}</h2>
      {feed && <p className="ui-error-feed">Feed: {feed}</p>}
      {description && <p id={descriptionId}>{description}</p>}
      {lastSuccess && <p className="ui-last-success">Last successful update: {lastSuccess}</p>}
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </section>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span className="ui-spinner-wrap" role="status">
      <LoaderCircle className="ui-spinner" aria-hidden="true" />
      <span className="ui-sr-only">{label}</span>
    </span>
  );
}
