export const CALENDAR_ORGANIZER_IDS = ["marita", "abdullah", "daniel", "zein", "ursula", "bassam"] as const;
export type CalendarOrganizerId = (typeof CALENDAR_ORGANIZER_IDS)[number];

export const CALENDAR_ORGANIZERS: Record<CalendarOrganizerId, {
  id: CalendarOrganizerId;
  name: string;
  shortName: string;
  email: string;
  emailEnvironmentVariable: `${Uppercase<CalendarOrganizerId>}_GOOGLE_EMAIL`;
}> = {
  marita: {
    id: "marita",
    name: "Marita Chedid",
    shortName: "Marita",
    email: "m.chedid@talentera.com",
    emailEnvironmentVariable: "MARITA_GOOGLE_EMAIL",
  },
  abdullah: {
    id: "abdullah",
    name: "Abdullah Mohamed",
    shortName: "Abdullah",
    email: "a.mohamed@talentera.com",
    emailEnvironmentVariable: "ABDULLAH_GOOGLE_EMAIL",
  },
  daniel: {
    id: "daniel",
    name: "Daniel Beaini",
    shortName: "Daniel",
    email: "d.beaini@bayt.net",
    emailEnvironmentVariable: "DANIEL_GOOGLE_EMAIL",
  },
  // Resolve additional work addresses privately on the server.
  zein: {
    id: "zein", name: "Zein Fares", shortName: "Zein", email: "",
    emailEnvironmentVariable: "ZEIN_GOOGLE_EMAIL",
  },
  ursula: {
    id: "ursula", name: "Ursula Waked", shortName: "Ursula", email: "",
    emailEnvironmentVariable: "URSULA_GOOGLE_EMAIL",
  },
  bassam: {
    id: "bassam", name: "Bassam Hamed", shortName: "Bassam", email: "",
    emailEnvironmentVariable: "BASSAM_GOOGLE_EMAIL",
  },
} as const;

export const DEFAULT_CALENDAR_ORGANIZER_ID: CalendarOrganizerId = "marita";

export function calendarOrganizerId(value: string | null | undefined): CalendarOrganizerId {
  return CALENDAR_ORGANIZER_IDS.find(id => id === value) ?? DEFAULT_CALENDAR_ORGANIZER_ID;
}

export function actorOrganizer(actor: string | null, managerName?: "Abdullah" | "Bassam" | null): CalendarOrganizerId | null {
  if (actor === "manager") return managerName === "Bassam" ? "bassam" : "abdullah";
  return actor === "daniel" || actor === "marita" || actor === "zein" || actor === "ursula" ? actor : null;
}

export function calendarOrganizer(id: CalendarOrganizerId) {
  return CALENDAR_ORGANIZERS[id];
}
