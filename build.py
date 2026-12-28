"""Builds main.js and styles.css. Same as: npm ci && npm run build

Kept so that release workflows written for version 1.x, which call "python3 build.py", continue to work.
"""
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
NPM = 'npm.cmd' if sys.platform == 'win32' else 'npm'

for args in (['ci', '--no-audit', '--no-fund'], ['run', 'build']):
    subprocess.run([NPM, *args], cwd=ROOT, check=True)
