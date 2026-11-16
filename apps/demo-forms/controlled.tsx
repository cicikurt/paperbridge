import React, { useState } from "react";
import { createRoot } from "react-dom/client";
function ControlledForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  return (
    <main>
      <h1>Synthetic React controlled form</h1>
      <p>Test fixture only. Email intentionally rejects programmatic values.</p>
      <label>
        Full name
        <input
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Email
        <input name="email" value={email} onChange={() => setEmail("")} />
      </label>
      <output aria-label="React state">
        {JSON.stringify({ name, email })}
      </output>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<ControlledForm />);
