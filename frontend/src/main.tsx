import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App, ComparisonApp } from "./app";
import "./styles.css";

const Site = import.meta.env.VITE_BASKETWISE_SITE === "compare" ? ComparisonApp : App;
createRoot(document.getElementById("root")!).render(<BrowserRouter><Site /></BrowserRouter>);
