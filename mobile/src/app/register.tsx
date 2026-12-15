import React from "react";
import { Redirect } from "expo-router";

/** Cadastro e login compartilham uma única entrada: telefone e confirmação por SMS. */
export default function RegisterScreen() {
  return <Redirect href="/login" />;
}
