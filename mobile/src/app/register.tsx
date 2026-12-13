import React from "react";
import { Redirect } from "expo-router";

/** O servidor usa cadastro automático após a confirmação do OTP por telefone. */
export default function RegisterScreen() {
  return <Redirect href="/login" />;
}
