import { css } from "lit";

/**
 * Home Assistantin teemamuuttujat ovat ensisijaisia. Ilman niitä käytetään omia
 * vaaleita ja tummia värejä. Opastekyltti pysyy tiensinisenä kaikissa teemoissa.
 */
export const theme = css`
  :host {
    --sign: var(--fuel-route-sign-color, #0a4c9b);
    --surface: var(--ha-card-background, var(--card-background-color, light-dark(#fff, #1c1f24)));
    --ink: var(--primary-text-color, light-dark(#17191c, #eceef1));
    --muted: var(--secondary-text-color, light-dark(#565d66, #a9b0ba));
    --line: var(--divider-color, light-dark(#d9dce0, #3a3f47));
    --accent: light-dark(#0a4c9b, #8fbdf5);
    --on-accent: light-dark(#fff, #10151c);
    --error: var(--error-color, light-dark(#b3261e, #f2b8b5));
    display: block;
    color: var(--ink);
    font-size: 1rem;
    line-height: 1.4;
  }
  :host([hidden]) {
    display: none;
  }
  * {
    box-sizing: border-box;
    min-width: 0;
  }
  button,
  input,
  select {
    font: inherit;
    color: inherit;
  }
  button,
  select {
    cursor: pointer;
  }
  button:disabled {
    cursor: default;
    opacity: 0.6;
  }
  :focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .primary {
    min-height: 44px;
    padding: 8px 20px;
    border: 0;
    border-radius: 6px;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }
  .plain {
    min-height: 44px;
    padding: 8px 12px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--accent);
    font-weight: 600;
  }
  .error {
    margin: 0;
    color: var(--error);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;

export const field = css`
  .field {
    display: grid;
    gap: 4px;
  }
  .field > label,
  .label {
    font-size: 0.875rem;
    color: var(--muted);
  }
  input:not([type="checkbox"]),
  select {
    width: 100%;
    height: 44px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
  }
`;
