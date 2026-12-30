module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "method_not_allowed" });
  }

  const id = String(req.query?.id || "");
  if (!/^\d+$/.test(id)) {
    return res.status(400).json({ error: "invalid_id" });
  }

  try {
    const response = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar?userIds=${encodeURIComponent(id)}&size=420x420&format=Png`
    );
    if (!response.ok) {
      console.error(`Roblox avatar lookup failed with status ${response.status}.`);
      return res.status(502).json({ error: "avatar_lookup_failed", url: null });
    }

    const payload = await response.json();
    const imageUrl = payload?.data?.[0]?.imageUrl;
    if (typeof imageUrl !== "string") {
      res.setHeader("Cache-Control", "s-maxage=300");
      return res.status(200).json({ url: null });
    }

    const avatarUrl = new URL(imageUrl);
    if (
      avatarUrl.protocol !== "https:" ||
      !(
        avatarUrl.hostname === "rbxcdn.com" ||
        avatarUrl.hostname.endsWith(".rbxcdn.com")
      )
    ) {
      console.error("Roblox avatar lookup returned an unexpected image host.");
      return res.status(502).json({ error: "avatar_lookup_failed", url: null });
    }

    res.setHeader("Cache-Control", "s-maxage=300");
    return res.status(200).json({ url: avatarUrl.href });
  } catch (error) {
    console.error("Roblox avatar lookup failed.", error);
    return res.status(502).json({ error: "avatar_lookup_failed", url: null });
  }
};
