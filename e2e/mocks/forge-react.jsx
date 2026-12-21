// Local e2e mock of @forge/react: renders the REAL src/frontend/index.jsx
// with semantic DOM elements so Playwright can drive it like a user.
// This is a UI harness only — it is not Atlassian/Forge rendering and proves
// nothing about the live installation (live evidence lives in docs/EVIDENCE.md).
import React from 'react';
import { createRoot } from 'react-dom/client';

export const Stack = ({ children }) => <div>{children}</div>;
export const Inline = ({ children }) => <div>{children}</div>;
export const Heading = ({ size, children }) =>
  size === 'large' ? <h1>{children}</h1>
    : size === 'medium' ? <h2>{children}</h2> : <h3>{children}</h3>;
export const Text = ({ children }) => <p>{children}</p>;
export const Button = ({ isDisabled, onClick, children }) => (
  <button type="button" disabled={!!isDisabled} onClick={onClick}>{children}</button>
);
export const Textfield = ({ value, onChange, placeholder }) => (
  <input value={value ?? ''} onChange={onChange} placeholder={placeholder} />
);
export const TextArea = ({ value, onChange, placeholder }) => (
  <textarea value={value ?? ''} onChange={onChange} placeholder={placeholder} />
);
export const Lozenge = ({ appearance, children }) => (
  <span data-appearance={appearance}>{children}</span>
);
export const SectionMessage = ({ appearance, title, children }) => (
  <section data-appearance={appearance} aria-label={title}>
    {title ? <div data-testid="section-message-title">{title}</div> : null}
    {children}
  </section>
);
export const Code = ({ children }) => <code>{children}</code>;
export const Spinner = () => <div role="status">Loading…</div>;

export default {
  render: element => createRoot(document.getElementById('root')).render(element),
};
