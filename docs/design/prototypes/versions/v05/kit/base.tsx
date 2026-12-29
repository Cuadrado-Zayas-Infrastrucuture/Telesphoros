import React from "react";
export function cn(...args: Array<string | undefined | false>) {
  return args.filter(Boolean).join(" ");
}
export const Textarea = "textarea";
type ButtonProps = React.ComponentProps<"button"> & {
  variant?: string;
  size?: string;
};
export function Button({ variant, size, ...props }: ButtonProps) {
  return <button type="button" {...props} />;
}
