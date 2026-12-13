import { useCallback, useRef } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";

/**
 * Executa `load` ao entrar na tela, em intervalos regulares e ao voltar do segundo plano.
 * O ref retornado indica se a tela ainda está focada, evitando setState após a saída.
 */
export function usePolling(load: () => Promise<void>, intervalMs: number) {
  const focused = useRef(false);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      let timer: ReturnType<typeof setInterval> | null = null;

      const tick = () => {
        if (focused.current && AppState.currentState !== "background") void load();
      };

      void tick();
      timer = setInterval(tick, intervalMs);
      const subscription = AppState.addEventListener("change", state => {
        if (state === "active") tick();
      });

      return () => {
        focused.current = false;
        if (timer) clearInterval(timer);
        subscription.remove();
      };
    }, [load, intervalMs])
  );

  return focused;
}
