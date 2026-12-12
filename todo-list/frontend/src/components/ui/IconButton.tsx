import type { ButtonHTMLAttributes } from "react";

// Une icône seule a besoin d'un nom pour les lecteurs d'écran.
export function IconButton({
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      className="icon"
      aria-label={label}
      title={label}
      {...props}
    />
  );
}
