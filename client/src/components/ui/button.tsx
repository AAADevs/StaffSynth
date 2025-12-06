import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[14px] text-sm font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0" +
  " overflow-clip bg-transparent shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] hover-elevate active-elevate-2",
  {
    variants: {
      variant: {
        default:
          "bg-[rgba(14,22,42,0.8)] text-[#f9faff] border-0",
        destructive:
          "bg-destructive text-destructive-foreground border-0",
        outline:
          // Shows the background color of whatever card / sidebar / accent background it is inside of.
          // Inherits the current text color.
          "bg-transparent border border-[rgba(38,52,83,0.3)] shadow-xs active:shadow-none",
        secondary: "bg-[rgba(14,22,42,0.8)] text-secondary-foreground border-0",
        // Add a transparent border so that when someone toggles a border on later, it doesn't shift layout/size.
        ghost: "bg-transparent border-0",
      },
      // Heights are set as "min" heights, because sometimes Ai will place large amount of content
      // inside buttons. With a min-height they will look appropriate with small amounts of content,
      // but will expand to fit large amounts of content.
      size: {
        default: "h-[46px] px-4",
        sm: "min-h-8 rounded-[14px] px-3 text-xs",
        lg: "h-[46px] rounded-[14px] px-8",
        icon: "h-9 w-9 rounded-[14px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    const baseClasses = buttonVariants({ variant, size })
    
    // For default and secondary variants, use glassmorphism/liquid glass effect
    if ((variant === "default" || variant === "secondary" || (!variant && variant !== "outline" && variant !== "ghost" && variant !== "destructive")) && size !== "icon") {
      return (
        <Comp
          className={cn(
            "relative overflow-hidden rounded-[14px]",
            "bg-[rgba(14,22,42,0.4)]",
            "backdrop-blur-[12px]",
            "border border-[rgba(255,255,255,0.1)]",
            "shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)]",
            "before:absolute before:inset-0 before:rounded-[14px] before:bg-gradient-to-b before:from-[rgba(255,255,255,0.1)] before:to-transparent before:pointer-events-none",
            "after:absolute after:inset-[1px] after:rounded-[13px] after:bg-gradient-to-t after:from-[rgba(0,0,0,0.1)] after:to-transparent after:pointer-events-none",
            baseClasses.replace("bg-[rgba(14,22,42,0.8)]", "").replace("overflow-clip", ""),
            className
          )}
          style={{
            backdropFilter: "blur(12px) saturate(180%)",
            WebkitBackdropFilter: "blur(12px) saturate(180%)",
          }}
          ref={ref}
          {...props}
        >
          {/* Content */}
          <span className="relative z-10 flex items-center justify-center gap-2">
            {children}
          </span>
        </Comp>
      )
    }
    
    return (
      <Comp
        className={cn(baseClasses, className)}
        ref={ref}
        {...props}
      >
        {children}
      </Comp>
    )
  },
)
Button.displayName = "Button"

export { Button, buttonVariants }
