import crypto from "crypto";
import express from "express";
import { Request, Response } from "express";
import WebSocket from "ws";
// @ts-ignore
import patch from "express-ws/lib/add-ws-method";

import { WAState } from "whatsapp-web.js";

import { SessionStatus, SyncOptions } from "../../interfaces/api";
import { initWhatsApp } from "../src/whatsapp";
import { initSync } from "../src/sync";
import { generateGoogleAuthUrl, getOAuth2ClientFromCode } from "../src/gapi";
import { deleteFromCache, getFromCache, setInCache } from "../src/cache";
import { enforcePayments } from "../src/config";
import { checkPurchase } from "../src/payments";

// Based on https://github.com/HenningM/express-ws/issues/86
const router = express.Router({ mergeParams: true });
patch(router);

function cleanup(sessionID: string) {
  /*
    Cleanup the session and client objects.
    This is done with a timeout to prevent cleanup on websocket disconnect
      and re-connect (for example, during a page refresh).
  */
  const timeout = setTimeout(async () => {
    if (getFromCache(sessionID, "whatsapp") !== undefined) {
      try {
        const client = getFromCache(sessionID, "whatsapp");
        deleteFromCache(sessionID, "whatsapp");
        client.destroy();
      } catch (e) {}
    }

    deleteFromCache(sessionID, "gauth");
    deleteFromCache(sessionID, "ws");
  }, 5 * 60 * 1000); // 5 minutes.

  setInCache(sessionID, "cleanup", timeout);
}

router.get("/", (req: Request, res: Response) => {
  res.send("{}");
});

router.ws("/ws", (ws: WebSocket, req: Request) => {
  if (getFromCache(req.sessionID, "cleanup") !== undefined) {
    clearTimeout(getFromCache(req.sessionID, "cleanup"));
    deleteFromCache(req.sessionID, "cleanup");
  }

  ws.addEventListener("close", () => cleanup(req.sessionID));
  setInCache(req.sessionID, "ws", ws);
});

// Used by route guard
router.get("/status", async (req: Request, res: Response) => {
  let whatsappConnected = false;
  try {
    whatsappConnected =
      (await getFromCache(req.sessionID, "whatsapp")?.getState()) ===
      WAState.CONNECTED;
  } catch {}

  const status: SessionStatus = {
    whatsappConnected,
    googleConnected: getFromCache(req.sessionID, "gauth") !== undefined,
    enforcePayments,
    purchased: enforcePayments
      ? getFromCache(req.sessionID, "purchased")
      : true,
  };

  res.send(status);
});

router.get("/init_whatsapp", async (req: Request, res: Response) => {
  if (getFromCache(req.sessionID, "whatsapp") !== undefined)
    try {
      const client = getFromCache(req.sessionID, "whatsapp");
      deleteFromCache(req.sessionID, "whatsapp");
      client.destroy();
    } catch (e) {}

  const client = initWhatsApp(req.sessionID);
  setInCache(req.sessionID, "whatsapp", client);
  res.send("{}");
});

router.get("/google_auth_start", (req: Request, res: Response) => {
  const state = crypto.randomBytes(16).toString("hex");
  setInCache(req.sessionID, "oauth_state", state);
  const redirectUri = `${req.protocol}://${req.get("host")}/api/google_callback`;
  const authUrl = generateGoogleAuthUrl(redirectUri, state);
  res.redirect(authUrl);
});

router.get("/google_callback", async (req: Request, res: Response) => {
  const { code, state, error } = req.query;

  if (error) {
    return res.redirect("/?error=google_auth_denied");
  }

  const storedState = getFromCache(req.sessionID, "oauth_state");
  if (!state || state !== storedState) {
    return res.redirect("/?error=invalid_state");
  }
  deleteFromCache(req.sessionID, "oauth_state");

  const redirectUri = `${req.protocol}://${req.get("host")}/api/google_callback`;
  try {
    const gAuth = await getOAuth2ClientFromCode(code as string, redirectUri);
    setInCache(req.sessionID, "gauth", gAuth);
    res.redirect("/options");
  } catch (e) {
    res.redirect("/?error=google_token_exchange_failed");
  }
});

router.get("/init_sync", (req: Request, res: Response) => {
  initSync(req.sessionID, req.query as SyncOptions);
  res.send("{}");
});

/*
  Revoke the service's access, so users don't have to unlink the device in
  WhatsApp and remove the app from their Google account by hand.
  `disconnected` is false when this session no longer holds a connection (for
  example it expired), in which case the UI falls back to manual instructions.
*/
router.post("/disconnect_whatsapp", async (req: Request, res: Response) => {
  const client = getFromCache(req.sessionID, "whatsapp");
  if (client === undefined) return res.send({ disconnected: false });

  deleteFromCache(req.sessionID, "whatsapp");
  let disconnected = false;
  try {
    // logout() unlinks this linked device from the user's phone.
    await client.logout();
    disconnected = true;
  } catch (e) {
    console.error(
      "WhatsApp logout failed:",
      e instanceof Error ? e.message : "Unknown error"
    );
  }
  await client.destroy().catch(() => {});
  res.send({ disconnected });
});

router.post("/disconnect_google", async (req: Request, res: Response) => {
  const gAuth = getFromCache(req.sessionID, "gauth");
  if (gAuth === undefined) return res.send({ disconnected: false });

  deleteFromCache(req.sessionID, "gauth");
  let disconnected = false;
  try {
    // Revoking the token removes the app from the user's Google account.
    await gAuth.revokeCredentials();
    disconnected = true;
  } catch (e) {
    console.error(
      "Google token revocation failed:",
      e instanceof Error ? e.message : "Unknown error"
    );
  }
  res.send({ disconnected });
});

router.post("/check_purchase",async (req: Request, res: Response) => {
  const email = req.body.email;
  const purchased = await checkPurchase(email);
  setInCache(req.sessionID, "purchased", purchased);
  setInCache(req.sessionID, "email", email);
  res.send({ purchased });
});

export default router;
