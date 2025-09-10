import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import Stripe from "stripe";
import bodyParser from "body-parser";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());

// Health check (Render uses this)
app.get("/healthz", (_req, res) => res.status(200).send("OK"));

// Serve static files from /public
app.use(express.static(path.join(__dirname, "public")));

// Stripe
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "";
const stripe = new Stripe(STRIPE_SECRET_KEY, { apiVersion: "2024-06-20" });

// Webhook must use RAW body (before express.json)
app.post("/webhook", bodyParser.raw({ type: "application/json" }), (req, res) => {
  const sig = req.headers["stripe-signature"];
  const whSecret = process.env.STRIPE_WEBHOOK_SECRET || "";
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, whSecret);
  } catch (err) {
    console.error("⚠️ Webhook signature verification failed:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }
  switch (event.type) {
    case "checkout.session.completed": {
      const s = event.data.object;
      const amount = ((s.amount_total ?? 0) / 100).toFixed(2);
      const currency = (s.currency || "usd").toUpperCase();
      const email = s.customer_details?.email || "Unknown email";
      console.log(`✅ Payment completed: $${amount} ${currency} from ${email} (session: ${s.id})`);
      break;
    }
    case "payment_intent.succeeded": {
      const pi = event.data.object;
      const amount = ((pi.amount_received ?? pi.amount ?? 0) / 100).toFixed(2);
      const currency = (pi.currency || "usd").toUpperCase();
      console.log(`✅ PaymentIntent succeeded: $${amount} ${currency} (${pi.id})`);
      break;
    }
    default:
      console.log(`ℹ️ Unhandled event type ${event.type}`);
  }
  res.json({ received: true });
});

// JSON for normal routes AFTER webhook
app.use(express.json());

// Create Checkout Session
app.post("/create-checkout-session", async (req, res) => {
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            product_data: { name: "OG MISFITS Tee" },
            unit_amount: 2500
          },
          quantity: 1
        }
      ],
      success_url: `${req.protocol}://${req.get("host")}/success.html`,
      cancel_url: `${req.protocol}://${req.get("host")}/cancel.html`
    });
    res.json({ url: session.url });
  } catch (err) {
    console.error("❌ create-checkout-session error:", err.message);
    res.status(500).json({ error: "Failed to create session" });
  }
});

// Start server (Render injects PORT; locally uses 10000)
const PORT = process.env.PORT || 10000;
app.listen(PORT, () => {
  if (!process.env.STRIPE_SECRET_KEY) {
    console.warn("⚠️ STRIPE_SECRET_KEY is not set.");
  }
  console.log(`🚀 Server listening on port ${PORT}`);
});
