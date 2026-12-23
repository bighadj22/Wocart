import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";
import { buttonVariants, type ButtonSize, type ButtonVariant } from "./button";

export function LinkButton({
  variant = "primary",
  size = "default",
  className = "",
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <a {...props} className={buttonVariants({ variant, size, className })} />
  );
}

interface IconLook {
  variant?: "ghost" | "solid" | "secondary" | "danger";
  size?: "default" | "sm";
}

function iconLook({ variant = "ghost", size = "default", className = "" }: IconLook & { className?: string }) {
  const variants = {
    ghost: "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground active:bg-foreground/[0.09]",
    solid: "bg-primary text-primary-foreground hover:bg-primary/85",
    secondary: "bg-card text-foreground shadow-button hover:bg-subtle active:bg-muted",
    danger: "text-muted-foreground hover:bg-[var(--tone-critical-bg)] hover:text-destructive active:bg-[var(--tone-critical-bg)]",
  };
  const sizeClasses = {
    default: "size-9 rounded-full pointer-coarse:size-10",
    sm: "size-8 rounded-full pointer-coarse:size-9",
  };
  return `grid shrink-0 place-items-center transition-[background-color,color,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-45 select-none outline-none focus-visible:ring-2 focus-visible:ring-ring ${sizeClasses[size]} ${variants[variant]} ${className}`;
}

export function IconButton({ variant, size, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & IconLook) {
  return <button {...props} className={iconLook({ variant, size, className })} />;
}

/** An icon that goes somewhere, looking as an `IconButton` does. */
export function IconLink({ variant, size, className, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string } & IconLook) {
  return <a {...props} className={iconLook({ variant, size, className })} />;
}
