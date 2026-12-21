import { forwardRef, type ButtonHTMLAttributes } from "react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "ghost"
  | "danger"
  | "dangerOutline"
  | "outline"
  | "brand";
export type ButtonSize = "default" | "sm" | "lg" | "icon";

const base =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-semibold transition-[background-color,box-shadow,color,transform] duration-150 ease-out select-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px disabled:pointer-events-none disabled:opacity-45 [&_svg]:shrink-0";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground hover:bg-primary/85",
  secondary:
    "bg-card text-card-foreground shadow-button hover:bg-subtle active:bg-muted",
  ghost:
    "text-foreground/80 hover:bg-foreground/[0.07] hover:text-foreground active:bg-foreground/[0.1]",
  danger:
    "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  dangerOutline:
    "bg-card text-destructive shadow-[inset_0_0_0_1px_var(--tone-critical-border)] hover:bg-[var(--tone-critical-bg)]",
  outline:
    "bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--input)] hover:bg-foreground/[0.04] active:bg-foreground/[0.07]",
  brand:
    "bg-brand text-brand-foreground hover:bg-brand/85",
};

const sizes: Record<ButtonSize, string> = {
  default: "h-9 px-4 text-sm pointer-coarse:h-10 pointer-coarse:px-4",
  sm: "h-8 px-3 text-xs pointer-coarse:h-9",
  lg: "h-11 px-5 text-sm",
  icon: "size-9 p-0 pointer-coarse:size-10",
};

export function buttonVariants(
  options: {
    variant?: ButtonVariant;
    size?: ButtonSize;
    className?: string;
  } = {},
) {
  const { variant = "primary", size = "default", className = "" } = options;
  return `${base} ${variants[variant]} ${sizes[size]} ${className}`;
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
  }
>(function Button(
  { variant = "primary", size = "default", className = "", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      {...props}
      className={buttonVariants({ variant, size, className })}
    />
  );
});
