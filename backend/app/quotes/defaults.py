"""Catalogue initial des prestations (prix de DÉMONSTRATION, à ajuster par l'administrateur).

Créé uniquement si le catalogue est vide ; jamais réécrit ensuite.
"""

from __future__ import annotations

from decimal import Decimal

SERVICES: tuple[tuple[str, str, str, str], ...] = (
    # (catégorie, désignation, unité, prix unitaire en Ariary)
    ("Installation", "Installation et repli de chantier", "forfait", "1500000"),
    ("Terrassement", "Débroussaillage et décapage du terrain", "m²", "4000"),
    ("Terrassement", "Fouilles en rigole pour fondations", "m³", "45000"),
    ("Fondations", "Béton de propreté dosé à 150 kg/m³", "m³", "420000"),
    ("Fondations", "Béton armé pour semelles", "m³", "980000"),
    ("Fondations", "Maçonnerie de moellons en soubassement", "m³", "350000"),
    ("Gros œuvre", "Maçonnerie de briques pleines", "m²", "65000"),
    ("Gros œuvre", "Maçonnerie d'agglos de ciment de 15 cm", "m²", "72000"),
    ("Gros œuvre", "Béton armé pour poteaux, poutres et chaînages", "m³", "1150000"),
    ("Gros œuvre", "Dalle pleine en béton armé de 15 cm", "m²", "185000"),
    ("Toiture", "Charpente en bois traité", "m²", "70000"),
    ("Toiture", "Couverture en tôle ondulée galvanisée", "m²", "48000"),
    ("Toiture", "Couverture en tuiles", "m²", "85000"),
    ("Toiture", "Étanchéité de toiture-terrasse", "m²", "60000"),
    ("Second œuvre", "Installation électrique complète", "m²", "55000"),
    ("Second œuvre", "Plomberie et appareils sanitaires", "ens", "4500000"),
    ("Second œuvre", "Porte en bois massif posée", "u", "650000"),
    ("Second œuvre", "Fenêtre en aluminium vitrée posée", "m²", "420000"),
    ("Finitions", "Enduit au mortier de ciment", "m²", "18000"),
    ("Finitions", "Carrelage au sol posé", "m²", "75000"),
    ("Finitions", "Peinture intérieure deux couches", "m²", "15000"),
    ("Finitions", "Peinture extérieure deux couches", "m²", "19000"),
)


def as_rows() -> list[dict[str, object]]:
    return [
        {"category": c, "designation": d, "unit": u, "unit_price": Decimal(p)}
        for c, d, u, p in SERVICES
    ]
