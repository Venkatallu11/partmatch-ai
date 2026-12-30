import crypto from "node:crypto";
export default function handler(req, res) {
  const VERIFICATION_TOKEN = process.env.EBAY_VERIFICATION_TOKEN;

  if (req.method === "GET") {
    // eBay sends a challenge code
    // We must hash it and return it
    const challengeCode = req.query.challenge_code;

    if (challengeCode) {
      if (!VERIFICATION_TOKEN)
        return res.status(503).json({ error: "Configuration required" });

      // eBay requires:
      // SHA256(challengeCode +
      //        verificationToken +
      //        endpoint URL)
      const endpoint =
        process.env.EBAY_ENDPOINT ||
        "https://partmatch-ai.vercel.app/api/ebay-notify";

      const hash = crypto
        .createHash("sha256")
        .update(challengeCode + VERIFICATION_TOKEN + endpoint)
        .digest("hex");

      return res.status(200).json({
        challengeResponse: hash,
      });
    }

    return res.status(200).json({ status: "eBay endpoint active" });
  }

  if (req.method === "POST") {
    // eBay sends account deletion notices
    // We just acknowledge receipt
    // Since we store nothing in a database
    // there is nothing to delete
    return res.status(200).json({ status: "received" });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
