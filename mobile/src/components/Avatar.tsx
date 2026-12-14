import React, { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { colors } from "./ui";

type AvatarProps = {
  name?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
  size?: number;
};

function initials(name?: string | null, username?: string | null) {
  const label = name?.trim() || username?.trim().replace(/^@/, "") || "?";
  const parts = label.split(/[\s._-]+/).filter(Boolean);
  return (parts.length > 1
    ? `${parts[0][0]}${parts[parts.length - 1][0]}`
    : label.slice(0, 2)
  ).toLocaleUpperCase();
}

export function Avatar({ name, username, avatarUrl, size = 44 }: AvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  useEffect(() => setFailedUrl(null), [avatarUrl]);

  const showImage = Boolean(avatarUrl && failedUrl !== avatarUrl);
  return (
    <View
      accessibilityLabel={`Foto de ${name?.trim() || username || "usuário"}`}
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: size / 2,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#164D68",
        borderWidth: 1,
        borderColor: "#254260",
      }}
    >
      {showImage ? (
        <Image
          source={{ uri: avatarUrl! }}
          onError={() => setFailedUrl(avatarUrl!)}
          resizeMode="cover"
          style={{ width: "100%", height: "100%" }}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text
          numberOfLines={1}
          style={{
            color: colors.text,
            fontWeight: "700",
            fontSize: Math.max(11, size * 0.34),
          }}
        >
          {initials(name, username)}
        </Text>
      )}
    </View>
  );
}
