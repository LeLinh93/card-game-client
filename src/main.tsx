import {createRoot} from "react-dom/client";
import "./index.css";
import {App} from "./App";
import {TurnDevice} from "./components/TurnDevice";

createRoot(document.getElementById("root")).render(<><App/><TurnDevice/></>);
