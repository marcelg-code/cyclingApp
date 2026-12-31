import { createRoot } from "react-dom/client";
import { App } from "./App";
import { MoveScreen, MovedNotice } from "./desktop/MoveScreen";
import { startView } from "./desktop/startView";
import "./styles.css";

const view = startView(window.location.hash);
createRoot(document.getElementById("root")!).render(
  view === "app" ? <App /> : view === "moved" ? <MovedNotice /> : <MoveScreen kind={view} />,
);
