<script lang="ts">
import { defineComponent } from "vue";
import { event } from "vue-gtag";
import { DisconnectResult, SessionStatus } from "../../../interfaces/api";

/*
  connected - this session holds a live connection we can revoke for the user.
  manual    - nothing to revoke from here (e.g. the session expired), so the
              user is shown how to remove access themselves.
  working   - revocation request in flight.
  done      - access revoked by the server.
  skipped   - user chose to keep this connection.
*/
type ServiceState =
  | "loading"
  | "connected"
  | "manual"
  | "working"
  | "done"
  | "skipped";
type Service = "whatsapp" | "google";

export default defineComponent({
  data: () => ({
    step: 0, // 0: Google, 1: WhatsApp, 2: Finished
    google: "loading" as ServiceState,
    whatsapp: "loading" as ServiceState,
    errorMessage: undefined as string | undefined,
  }),

  async mounted() {
    try {
      const res = await fetch("/api/status", { credentials: "include" });
      const status: SessionStatus = await res.json();
      this.google = status.googleConnected ? "connected" : "manual";
      this.whatsapp = status.whatsappConnected ? "connected" : "manual";
    } catch {
      this.google = "manual";
      this.whatsapp = "manual";
    }
  },

  methods: {
    async disconnect(service: Service) {
      this.errorMessage = undefined;
      this[service] = "working";
      const endpoint =
        service === "whatsapp" ? "disconnect_whatsapp" : "disconnect_google";
      try {
        const res = await fetch(`/api/${endpoint}`, {
          method: "POST",
          credentials: "include",
        });
        const result: DisconnectResult = await res.json();
        if (result.disconnected) {
          this[service] = "done";
          event(`disconnect_${service}`, { method: "Google" });
        } else {
          this[service] = "manual";
          this.errorMessage =
            "We couldn't remove access automatically. Please follow the steps below.";
        }
      } catch {
        this[service] = "manual";
        this.errorMessage =
          "We couldn't reach the server. Please follow the steps below.";
      }
    },

    skip(service: Service) {
      this[service] = "skipped";
      this.next();
    },

    next() {
      this.errorMessage = undefined;
      this.step++;
    },

    summary(state: ServiceState): string {
      if (state === "done") return "disconnected";
      if (state === "skipped") return "kept connected";
      return "removed by you (manual steps)";
    },
  },
});
</script>

<template>
  <div id="disconnect" class="hero h-full bg-base-200">
    <div class="hero-content text-center">
      <div class="max-w-md">
        <h1 class="text-5xl font-bold">Disconnect</h1>
        <p class="py-6">
          Remove this service's access to your Google and WhatsApp accounts.
          You can reconnect at any time to sync again.
        </p>

        <ul class="steps w-full mb-6">
          <li class="step" :class="{ 'step-primary': step >= 0 }">Google</li>
          <li class="step" :class="{ 'step-primary': step >= 1 }">WhatsApp</li>
          <li class="step" :class="{ 'step-primary': step >= 2 }">Done</li>
        </ul>

        <div
          role="alert"
          v-if="errorMessage"
          class="inline-flex mb-4 alert alert-warning"
        >
          <span>{{ errorMessage }}</span>
        </div>

        <!-- Step 1: Google -->
        <div v-if="step === 0" class="card bg-base-100 shadow-md">
          <div class="card-body items-center">
            <h2 class="card-title">Disconnect Google</h2>

            <span
              v-if="google === 'loading'"
              class="loading loading-spinner loading-lg"
            ></span>

            <template v-if="google === 'connected' || google === 'working'">
              <p>
                This revokes the service's permission to access your Google
                Contacts.
              </p>
              <div class="card-actions mt-2">
                <button
                  class="btn btn-error"
                  :disabled="google === 'working'"
                  @click="disconnect('google')"
                >
                  <span
                    v-if="google === 'working'"
                    class="loading loading-spinner"
                  ></span>
                  Disconnect Google
                </button>
                <button
                  class="btn btn-ghost"
                  :disabled="google === 'working'"
                  @click="skip('google')"
                >
                  Skip
                </button>
              </div>
            </template>

            <template v-if="google === 'done'">
              <div class="badge badge-success">Google disconnected</div>
              <div class="card-actions mt-2">
                <button class="btn btn-primary" @click="next">Next</button>
              </div>
            </template>

            <details
              v-if="google !== 'loading' && google !== 'done'"
              class="collapse collapse-arrow bg-base-200 mt-4 text-left"
              :open="google === 'manual'"
            >
              <summary class="collapse-title font-semibold">
                {{
                  google === "manual"
                    ? "Remove access in your Google account"
                    : "Or do it yourself"
                }}
              </summary>
              <div class="collapse-content">
                <ol class="list-decimal pl-5 space-y-4">
                  <li>
                    Open
                    <a
                      class="link link-primary"
                      href="https://myaccount.google.com/linkedapps"
                      target="_blank"
                      rel="noopener"
                      >Linked apps</a
                    >
                    in your Google account and select
                    <b>WhatsApp Contact Sync</b> (not WhatsApp Messenger).
                    <img
                      class="rounded-box shadow mt-2"
                      src="/disconnect/google-1.webp"
                      alt="Google Linked apps list with WhatsApp Contact Sync highlighted"
                    />
                  </li>
                  <li>
                    Click <b>Delete all</b>.
                    <img
                      class="rounded-box shadow mt-2"
                      src="/disconnect/google-2.webp"
                      alt="WhatsApp Contact Sync access page with Delete all highlighted"
                    />
                  </li>
                  <li>
                    Click <b>Confirm</b>.
                    <img
                      class="rounded-box shadow mt-2"
                      src="/disconnect/google-3.webp"
                      alt="Delete all confirmation dialog with Confirm highlighted"
                    />
                  </li>
                </ol>
              </div>
            </details>

            <div v-if="google === 'manual'" class="card-actions mt-2">
              <button class="btn btn-primary" @click="next">Next</button>
            </div>
          </div>
        </div>

        <!-- Step 2: WhatsApp -->
        <div v-if="step === 1" class="card bg-base-100 shadow-md">
          <div class="card-body items-center">
            <h2 class="card-title">Disconnect WhatsApp</h2>

            <template v-if="whatsapp === 'connected' || whatsapp === 'working'">
              <p>
                This logs the service out and removes it from
                <b>Linked devices</b> on your phone.
              </p>
              <div class="card-actions mt-2">
                <button
                  class="btn btn-error"
                  :disabled="whatsapp === 'working'"
                  @click="disconnect('whatsapp')"
                >
                  <span
                    v-if="whatsapp === 'working'"
                    class="loading loading-spinner"
                  ></span>
                  Disconnect WhatsApp
                </button>
                <button
                  class="btn btn-ghost"
                  :disabled="whatsapp === 'working'"
                  @click="skip('whatsapp')"
                >
                  Skip
                </button>
              </div>
            </template>

            <template v-if="whatsapp === 'done'">
              <div class="badge badge-success">WhatsApp disconnected</div>
              <div class="card-actions mt-2">
                <button class="btn btn-primary" @click="next">Finish</button>
              </div>
            </template>

            <details
              v-if="whatsapp !== 'done'"
              class="collapse collapse-arrow bg-base-200 mt-4 text-left"
              :open="whatsapp === 'manual'"
            >
              <summary class="collapse-title font-semibold">
                {{
                  whatsapp === "manual"
                    ? "Unlink the service on your phone"
                    : "Or do it yourself"
                }}
              </summary>
              <div class="collapse-content">
                <ol class="list-decimal pl-5 space-y-4">
                  <li>
                    In WhatsApp on your phone, open <b>Linked devices</b>
                    (under <b>Settings</b> on iPhone, or the <b>⋮</b> menu on
                    Android). Tap the <b>Google Chrome (Mac OS)</b> device that
                    was active around the time you synced.
                    <img
                      class="rounded-box shadow mt-2 mx-auto w-56"
                      src="/disconnect/whatsapp-1.webp"
                      alt="WhatsApp Linked devices list with Google Chrome (Mac OS) highlighted"
                    />
                  </li>
                  <li>
                    Tap <b>Log out</b>.
                    <img
                      class="rounded-box shadow mt-2 mx-auto w-56"
                      src="/disconnect/whatsapp-2.webp"
                      alt="WhatsApp device details with Log out highlighted"
                    />
                  </li>
                  <li>
                    Tap <b>Log out</b> again to confirm.
                    <img
                      class="rounded-box shadow mt-2 mx-auto w-56"
                      src="/disconnect/whatsapp-3.webp"
                      alt="Log out confirmation dialog with Log out highlighted"
                    />
                  </li>
                </ol>
              </div>
            </details>

            <div v-if="whatsapp === 'manual'" class="card-actions mt-2">
              <button class="btn btn-primary" @click="next">Finish</button>
            </div>
          </div>
        </div>

        <!-- Step 3: Done -->
        <div v-if="step === 2" class="card bg-base-100 shadow-md">
          <div class="card-body items-center">
            <h2 class="card-title">All done</h2>
            <ul class="text-left space-y-1">
              <li>Google: <b>{{ summary(google) }}</b></li>
              <li>WhatsApp: <b>{{ summary(whatsapp) }}</b></li>
            </ul>
            <div class="card-actions mt-2">
              <router-link to="/" class="btn btn-primary"
                >Back to home</router-link
              >
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped></style>
