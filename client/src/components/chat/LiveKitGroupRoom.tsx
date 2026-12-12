import { AudioConference, LiveKitRoom, RoomAudioRenderer, VideoConference } from "@livekit/components-react";
import "@livekit/components-styles";

type LiveKitGroupRoomProps = {
  token: string;
  serverUrl: string;
  mode: "audio" | "video";
  onConnected: () => void;
  onDisconnected: () => void;
  onError: (error: Error) => void;
};

export default function LiveKitGroupRoom({
  token,
  serverUrl,
  mode,
  onConnected,
  onDisconnected,
  onError,
}: LiveKitGroupRoomProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect
      audio
      video={mode === "video"}
      onConnected={onConnected}
      onDisconnected={onDisconnected}
      onError={onError}
    >
      <RoomAudioRenderer />
      {mode === "video" ? <VideoConference /> : <AudioConference />}
    </LiveKitRoom>
  );
}
