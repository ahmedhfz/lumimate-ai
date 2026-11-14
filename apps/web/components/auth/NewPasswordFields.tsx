"use client";

import type { Ref } from "react";
import { TextField } from "@/components/ui/glass";
import { confirmError } from "./auth-validation";

// Yeni şifre + tekrar (şifremi unuttum 3. adım ve bağlantıyla sıfırlama). Tekrar alanı doluyken eşleşme canlı denetlenir.

type NewPasswordFieldsProps = {
  /**
   * Şifresi değişen hesabın e-postası. Formda görünür bir hesap alanı yok; şifre yöneticisi yeni şifreyi hangi kayda
   * yazacağını bu gizli alandan okur. Bilinmiyorsa verilmez (alan eklenmez).
   */
  username?: string;
  password: string;
  confirm: string;
  onPasswordChange: (value: string) => void;
  onConfirmChange: (value: string) => void;
  errors: { password?: string; confirm?: string };
  disabled?: boolean;
  passwordRef?: Ref<HTMLInputElement>;
  confirmRef?: Ref<HTMLInputElement>;
};

export function NewPasswordFields({
  username,
  password,
  confirm,
  onPasswordChange,
  onConfirmChange,
  errors,
  disabled,
  passwordRef,
  confirmRef,
}: NewPasswordFieldsProps) {
  const confirmMessage = errors.confirm || confirmError(password, confirm, true);

  return (
    <>
      {/* Görsel olarak gizli ama DOM'da ve görüntülenen (display:none alanı bazı şifre yöneticileri yok sayar); salt
          okunur, sekme sırasına girmez, ekran okuyucu atlar. */}
      {username ? (
        <input
          type="email"
          name="email"
          autoComplete="username"
          value={username}
          readOnly
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
        />
      ) : null}
      <TextField
        ref={passwordRef}
        label="Yeni şifre"
        icon="lock-keyhole"
        name="password"
        type="password"
        autoComplete="new-password"
        placeholder="Yeni Şifre"
        value={password}
        error={errors.password}
        disabled={disabled}
        onChange={(event) => onPasswordChange(event.target.value)}
      />
      <TextField
        ref={confirmRef}
        label="Yeni şifre tekrar"
        icon="lock-keyhole"
        name="confirm_password"
        type="password"
        autoComplete="new-password"
        placeholder="Yeni Şifre Tekrar"
        value={confirm}
        error={confirmMessage || undefined}
        disabled={disabled}
        onChange={(event) => onConfirmChange(event.target.value)}
      />
    </>
  );
}
