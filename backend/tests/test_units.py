"""Tests unitaires des primitives (sans HTTP)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from cryptography.exceptions import InvalidTag
from pydantic import ValidationError

from app.audit.service import _sanitize
from app.auth.schemas import ChangePasswordIn, LoginIn, MfaCodeIn, RecoveryChallengeIn, RegisterIn
from app.core import clock
from app.core.security import (
    InvalidTokenError,
    create_access_token,
    decode_access_token,
    decrypt_secret,
    encrypt_secret,
    generate_token,
    hash_password,
    hash_token,
    password_needs_rehash,
    verify_password,
)
from app.core.validation import (
    clean_text,
    normalize_email,
    normalize_phone,
    password_problems,
    validate_person_name,
)
from app.mfa import totp
from app.mfa.service import _new_recovery_code, normalize_recovery_code
from app.notifications.service import _mask


class TestPasswords:
    def test_argon2id_hash_and_verify(self) -> None:
        hashed = hash_password("Maison-Solide-2026")
        assert hashed.startswith("$argon2id$")
        assert verify_password(hashed, "Maison-Solide-2026")
        assert not verify_password(hashed, "maison-solide-2026")
        assert not password_needs_rehash(hashed)

    def test_unique_salts(self) -> None:
        assert hash_password("x") != hash_password("x")

    def test_verify_handles_missing_or_corrupt_hash(self) -> None:
        assert verify_password(None, "x") is False
        assert verify_password("pas-un-hash", "x") is False

    @pytest.mark.parametrize(
        ("password", "expected"),
        [
            ("court1A", "Au moins 12"),
            ("toutenminuscule1", "majuscule"),
            ("TOUTENMAJUSCULE1", "minuscule"),
            ("SansChiffreIci", "chiffre"),
            ("Toit-Maison-2026", None),
            ("password1234", "courant"),
            ("A" * 120 + "a1" + "b" * 10, "128"),
        ],
    )
    def test_password_policy(self, password: str, expected: str | None) -> None:
        problems = " ".join(password_problems(password))
        if expected is None:
            assert problems == ""
        else:
            assert expected in problems

    def test_password_must_not_contain_email(self) -> None:
        assert password_problems("Rakoto-Maison-2026", email="rakoto@exemple.mg")
        assert not password_problems("Toit-Maison-2026", email="rakoto@exemple.mg")


class TestTokens:
    def test_generate_and_hash(self) -> None:
        token = generate_token()
        assert len(token) >= 43
        assert hash_token(token) == hash_token(token) and len(hash_token(token)) == 64
        assert generate_token() != token

    def test_access_token_roundtrip(self) -> None:
        user_id, session_id = uuid.uuid4(), uuid.uuid4()
        token, expires = create_access_token(user_id, session_id)
        claims = decode_access_token(token)
        assert claims.user_id == user_id and claims.session_id == session_id
        assert timedelta(minutes=14) < expires - datetime.now(UTC) <= timedelta(minutes=15)

    def test_access_token_expired(self) -> None:
        clock.shift(timedelta(minutes=-16))
        token, _ = create_access_token(uuid.uuid4(), uuid.uuid4())
        clock.reset()
        with pytest.raises(InvalidTokenError):
            decode_access_token(token)

    def test_access_token_tampered(self) -> None:
        token, _ = create_access_token(uuid.uuid4(), uuid.uuid4())
        with pytest.raises(InvalidTokenError):
            decode_access_token(token[:-2] + ("AA" if token[-2:] != "AA" else "BB"))


class TestEncryption:
    def test_aes_gcm_roundtrip_and_binding(self) -> None:
        blob = encrypt_secret("JBSWY3DPEHPK3PXP", b"user-1")
        assert b"JBSWY3DPEHPK3PXP" not in blob
        assert decrypt_secret(blob, b"user-1") == "JBSWY3DPEHPK3PXP"
        with pytest.raises(InvalidTag):
            decrypt_secret(blob, b"user-2")
        tampered = blob[:-1] + bytes([blob[-1] ^ 1])
        with pytest.raises(InvalidTag):
            decrypt_secret(tampered, b"user-1")


class TestTotp:
    def test_secret_and_uri(self) -> None:
        secret = totp.new_secret()
        assert len(secret) == 32
        uri = totp.provisioning_uri(secret, "hery@exemple.mg")
        assert uri.startswith("otpauth://totp/IOLTY:hery%40exemple.mg?secret=")
        assert "issuer=IOLTY" in uri

    def test_rfc6238_vector(self) -> None:
        # Vecteur de la RFC 6238 (SHA1, T=59 s) tronqué à 6 chiffres.
        secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
        assert totp.code_at(secret, datetime.fromtimestamp(59, UTC)) == "287082"

    def test_matching_step_window(self) -> None:
        secret = totp.new_secret()
        now = datetime(2026, 12, 5, 12, 0, 15, tzinfo=UTC)
        step = int(now.timestamp()) // 30
        assert totp.matching_step(secret, totp.code_at(secret, now), now) == step
        assert (
            totp.matching_step(secret, totp.code_at(secret, now - timedelta(seconds=30)), now)
            == step - 1
        )
        assert (
            totp.matching_step(secret, totp.code_at(secret, now + timedelta(seconds=30)), now)
            == step + 1
        )
        assert (
            totp.matching_step(secret, totp.code_at(secret, now - timedelta(seconds=90)), now)
            is None
        )
        assert totp.matching_step(secret, "12345", now) is None
        assert totp.matching_step(secret, "abcdef", now) is None


class TestRecoveryCodes:
    def test_format(self) -> None:
        code = _new_recovery_code()
        assert len(code) == 11 and code[5] == "-"
        assert not set(code.replace("-", "")) & set("01IOL")

    def test_normalization(self) -> None:
        assert normalize_recovery_code(" abcde-fghjk ") == "ABCDEFGHJK"


class TestValidation:
    def test_email(self) -> None:
        assert normalize_email("  Hery.Rabe@Exemple.MG ") == "hery.rabe@exemple.mg"
        for bad in ("pas-un-email", "a@", "@b.mg", "a b@c.mg", "x" * 250 + "@b.mg"):
            with pytest.raises(ValueError):
                normalize_email(bad)

    def test_names(self) -> None:
        assert validate_person_name("  Jean-Luc   O'Neil ") == "Jean-Luc O'Neil"
        assert validate_person_name("Ravalomanana") == "Ravalomanana"
        assert validate_person_name("Zoé") == "Zoé"
        for bad in ("", "   ", "R2D2", "<b>", "Jean\nLuc", "-Jean", "x" * 81):
            with pytest.raises(ValueError):
                validate_person_name(bad)

    def test_phone(self) -> None:
        assert normalize_phone("034 12 345 67") == "+261341234567"
        assert normalize_phone("+33 6 12 34 56 78") == "+33612345678"
        assert normalize_phone("") is None and normalize_phone(None) is None
        with pytest.raises(ValueError):
            normalize_phone("12")
        with pytest.raises(ValueError):
            normalize_phone("abc")

    def test_clean_text(self) -> None:
        assert clean_text("  a   b ", max_length=10) == "a b"
        assert clean_text(" l1\nl2 ", max_length=10, multiline=True) == "l1\nl2"
        with pytest.raises(ValueError):
            clean_text("a\x00b", max_length=10)
        with pytest.raises(ValueError):
            clean_text("a\nb", max_length=10)
        with pytest.raises(ValueError):
            clean_text("abcdef", max_length=3)


class TestSchemas:
    def test_register_schema(self) -> None:
        base = {
            "email": "a@exemple.mg",
            "first_name": "A",
            "last_name": "B",
            "password": "Maison-Solide-2026",
            "password_confirm": "Maison-Solide-2026",
            "accept_terms": True,
        }
        assert RegisterIn(**base).email == "a@exemple.mg"
        # Le refus sans acceptation dépend de la version en vigueur : voir test_legal.py.
        assert RegisterIn(**{**base, "accept_terms": False}).terms_version_id is None
        with pytest.raises(ValidationError):
            RegisterIn(**base, terms_version_id="pas-un-uuid")
        with pytest.raises(ValidationError, match="correspondent"):
            RegisterIn(**{**base, "password_confirm": "Autre-Maison-2026"})
        with pytest.raises(ValidationError):
            RegisterIn(**{**base, "role": "ADMIN"})

    def test_login_and_codes(self) -> None:
        with pytest.raises(ValidationError):
            LoginIn(email="", password="x")
        with pytest.raises(ValidationError):
            MfaCodeIn(code="12345a")
        with pytest.raises(ValidationError):
            RecoveryChallengeIn(challenge_token="A" * 43, recovery_code="<script>")
        with pytest.raises(ValidationError, match="différent"):
            ChangePasswordIn(
                current_password="Maison-Solide-2026",
                new_password="Maison-Solide-2026",
                new_password_confirm="Maison-Solide-2026",
            )


class TestAuditAndMasking:
    def test_sanitize_removes_secrets(self) -> None:
        cleaned = _sanitize(
            {
                "reason": "ok",
                "password": "x",
                "nested": {"token": "y", "keep": 1},
                "otp_code": "1",
                "id": uuid.UUID(int=1),
            }
        )
        assert cleaned == {"reason": "ok", "nested": {"keep": 1}, "id": str(uuid.UUID(int=1))}

    def test_mask_email(self) -> None:
        assert _mask("hery.rabe@exemple.mg") == "he•••••••@exemple.mg"
        assert _mask("ab@x.mg") == "a•@x.mg"


class TestSettings:
    def test_rejects_short_secret_and_bad_key(self) -> None:
        from app.core.config import Settings

        with pytest.raises(ValidationError):
            Settings(
                database_url="postgresql://x", jwt_secret="court", mfa_encryption_key="A" * 43 + "="
            )  # type: ignore[arg-type]
        with pytest.raises(ValidationError):
            Settings(database_url="postgresql://x", jwt_secret="x" * 40, mfa_encryption_key="QUJD")  # type: ignore[arg-type]

    def test_production_guards(self) -> None:
        from app.core.config import Settings

        with pytest.raises(ValidationError, match="COOKIE_SECURE"):
            Settings(
                environment="production",
                cookie_secure=False,
                database_url="postgresql://x",
                jwt_secret="x" * 40,
                mfa_encryption_key="A" * 43 + "=",
            )  # type: ignore[arg-type]
