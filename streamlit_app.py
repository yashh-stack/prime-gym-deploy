from pathlib import Path

import streamlit as st
from streamlit.components.v1 import declare_component

from assets import install

st.set_page_config(page_title="Form | Prime", layout="wide")
site = Path(__file__).resolve().parent / "site"


@st.cache_resource(show_spinner="Verifying pose model and runtime…")
def assets():
    install(site / "vendor")
    return True


assets()
st.title("Training session")
st.caption(
    "Choose one exercise and a rep goal below. Camera frames and uploaded video stay on this device."
)
tracker = declare_component("prime_rep_tracker", path=str(site))
tracker(key="local_tracker", default=None)
