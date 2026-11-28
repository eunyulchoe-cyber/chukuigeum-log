import { useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { NativeBridge } from "./components/NativeBridge";
import { Splash } from "./components/Splash";
import { shouldShowSplash } from "./lib/firstRun";
import { Admin } from "./pages/Admin";
import { DriveCallback } from "./pages/DriveCallback";
import { EventForm } from "./pages/EventForm";
import { GuestUpload } from "./pages/GuestUpload";
import { Home } from "./pages/Home";
import { Privacy } from "./pages/Privacy";
import { Reception } from "./pages/Reception";

export default function App() {
  const location = useLocation();
  const [splash, setSplash] = useState(() => shouldShowSplash());
  return (
    <>
      <NativeBridge />
      <div key={location.pathname} className="page-fade">
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/new" element={<EventForm />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/drive-callback" element={<DriveCallback />} />
          <Route path="/e/:eventId" element={<Reception />} />
          <Route path="/e/:eventId/edit" element={<EventForm />} />
          <Route path="/e/:eventId/admin" element={<Admin />} />
          <Route path="/g/:eventId/:guestId" element={<GuestUpload />} />
          <Route path="/u/:token" element={<GuestUpload />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      {splash ? <Splash onDone={() => setSplash(false)} /> : null}
    </>
  );
}
