export function getEmployeeStatusLabel(status?: string | null): string {
  if (status === "active") return "Active";
  if (status === "on_leave") return "On Leave";
  if (status === "disabled") return "Disabled";
  return "Inactive";
}

export function getEmployeeStatusBadgeStyles(status?: string | null) {
  if (status === "active") {
    return {
      blur: "bg-[rgba(92,255,113,0.3)]",
      bg: "bg-[rgba(92,255,113,0.2)]",
      text: "text-[#c4ffd0]",
    };
  }

  if (status === "on_leave") {
    return {
      blur: "bg-[rgba(255,193,7,0.3)]",
      bg: "bg-[rgba(255,193,7,0.2)]",
      text: "text-[#ffd966]",
    };
  }

  if (status === "disabled") {
    return {
      blur: "bg-[rgba(255,62,122,0.25)]",
      bg: "bg-[rgba(255,62,122,0.18)]",
      text: "text-[#ff9fbc]",
    };
  }

  return {
    blur: "bg-[rgba(255,193,7,0.3)]",
    bg: "bg-[rgba(255,193,7,0.2)]",
    text: "text-[#ffd966]",
  };
}
