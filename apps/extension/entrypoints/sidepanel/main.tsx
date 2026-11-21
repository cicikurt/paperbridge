import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ProtectedWorkspace } from "./ProtectedWorkspace";
import { protectedBuild } from "../../lib/protected-storage";
import "./style.css";
createRoot(document.getElementById("root")!).render(protectedBuild ? <ProtectedWorkspace /> : <App />);
