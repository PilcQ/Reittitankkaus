/** Ne osat Home Assistantin hass-oliosta, joita kortti käyttää. */
export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
}

export interface Hass {
  states: Record<string, HassEntity>;
  user?: { id: string; is_admin: boolean };
  locale: { language: string; number_format: string };
  themes: { darkMode: boolean };
  connection: {
    subscribeMessage(callback: (event: unknown) => void, message: { type: string }): Promise<() => void>;
  };
  callWS<T>(message: { type: string; [key: string]: unknown }): Promise<T>;
}

/** Käyttäjän number_format-asetus Intl-kieleksi. */
export function numberLocale({ language, number_format }: Hass["locale"]): string {
  switch (number_format) {
    case "comma_decimal":
    case "none":
      return "en-US";
    case "decimal_comma":
      return "de";
    case "space_comma":
      return "fr";
    case "quote_decimal":
      return "de-CH";
    case "system":
      return navigator.language;
    default:
      return language;
  }
}
