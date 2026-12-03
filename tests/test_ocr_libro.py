import extract_and_audit as eaa


def test_guardar_cita_libro_ocio_guarda_en_frases_sin_tocar_libros(monkeypatch):
    llamadas = []
    monkeypatch.setattr(eaa, "DB_FRASES", "db-frases-test")
    monkeypatch.setattr(eaa, "DB_LIBROS", "db-libros-test")
    monkeypatch.setattr(eaa, "crear_frase_relacion", lambda d: llamadas.append(("frase", d)))
    monkeypatch.setattr(eaa, "crear_libro_ocio", lambda d: llamadas.append(("libro", d)))

    eaa.guardar_cita_libro_ocio({
        "titulo": "Hábitos Atómicos",
        "autor": "James Clear",
        "texto": "Los hábitos son el interés compuesto de la superación personal.",
        "agregar_pendiente": False,
    })

    assert llamadas == [
        ("frase", {
            "frase": "Los hábitos son el interés compuesto de la superación personal.",
            "autor": "James Clear — Hábitos Atómicos",
        })
    ]


def test_guardar_cita_libro_ocio_agrega_libro_pendiente_si_no_existe(monkeypatch):
    llamadas = []
    monkeypatch.setattr(eaa, "DB_FRASES", "db-frases-test")
    monkeypatch.setattr(eaa, "DB_LIBROS", "db-libros-test")
    monkeypatch.setattr(eaa, "crear_frase_relacion", lambda d: llamadas.append(("frase", d)))
    monkeypatch.setattr(eaa, "crear_libro_ocio", lambda d: llamadas.append(("libro", d)))
    monkeypatch.setattr(eaa, "_consultar_bd_salud", lambda *a, **kw: ([], {}))

    eaa.guardar_cita_libro_ocio({
        "titulo": "El hombre en busca de sentido",
        "autor": "Viktor Frankl",
        "texto": "Quien tiene un porqué para vivir...",
        "agregar_pendiente": True,
    })

    assert ("libro", {
        "titulo": "El hombre en busca de sentido",
        "autor": "Viktor Frankl",
        "estado": "No empezado",
    }) in llamadas


def test_guardar_cita_libro_ocio_no_duplica_libro_existente(monkeypatch):
    llamadas = []
    monkeypatch.setattr(eaa, "DB_FRASES", "db-frases-test")
    monkeypatch.setattr(eaa, "DB_LIBROS", "db-libros-test")
    monkeypatch.setattr(eaa, "crear_frase_relacion", lambda d: llamadas.append(("frase", d)))
    monkeypatch.setattr(eaa, "crear_libro_ocio", lambda d: llamadas.append(("libro", d)))
    monkeypatch.setattr(
        eaa,
        "_consultar_bd_salud",
        lambda *a, **kw: (
            [{"properties": {"Title": {"title": [{"plain_text": "hábitos atómicos"}]}}}],
            {},
        ),
    )

    eaa.guardar_cita_libro_ocio({
        "titulo": "Hábitos Atómicos",
        "autor": "James Clear",
        "texto": "Cita nueva",
        "agregar_pendiente": True,
    })

    assert len(llamadas) == 1
    assert llamadas[0][0] == "frase"
