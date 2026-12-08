#!/usr/bin/env python3
"""Reproducible SWF bytecode patch builder for Rogue Soul 2.

Author: Duke Nguyen <duc.nguyen@onethesis.com>

Applies verified ActionScript 3.0 patches from the unmodified archival SWF into
the deployed web SWF using JPEXS FFDec:
  - P1..P6: Web compatibility & original gameplay bugfixes
  - W1..W35: True non-zoom widescreen world expansion (NO_SCALE + Global.uiRoot)
  - T1..T2 + hooks: Sandboxed ExternalInterface live trainer bridge & GA neutralization
  - S1..S4 + hooks: Third-party ad/portal stripping & Duke Nguyen sponsor plaque

Then runs automated script-count and re-decompilation verification checks.
"""

from __future__ import annotations

import argparse
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

EXPECTED_ORIGINAL_SHA256 = (
    "a8adc1fc99ea96c2f5a07f3acaf1df307d04813bbf8cdfdcf3dd99cb263f8b15"
)
EXPECTED_SCRIPT_COUNT = 1322

DEFAULT_FFDEC_CANDIDATES = (
    Path("tools/ffdec/ffdec.jar"),
    Path(r"C:\Program Files (x86)\FFDec\ffdec.jar"),
    Path(r"C:\Program Files\FFDec\ffdec.jar"),
    Path("/usr/share/ffdec/ffdec.jar"),
    Path("/usr/local/share/ffdec/ffdec.jar"),
)

FFDEC_ERROR_PATTERN = re.compile(
    r"(?:^|\b)(?:ERROR|SEVERE|Exception|Cannot compile|CompilationException|ParseException)(?:\b|:)",
    re.MULTILINE,
)


@dataclass(frozen=True)
class PatchSpec:
    """Declarative specification for a single AS3 class patch."""

    patch_id: str
    class_name: str
    rel_script_path: str
    summary: str
    transform: Callable[[str], str]
    must_contain: tuple[str, ...]
    must_not_contain: tuple[str, ...]
    pass_index: int = 1


def _replace_exact(text: str, old: str, new: str, label: str) -> str:
    """Replace an exact single occurrence, failing loudly if ambiguous or missing."""
    count = text.count(old)
    if count != 1:
        raise RuntimeError(
            f"Patch anchor '{label}' expected exactly 1 match, found {count}"
        )
    return text.replace(old, new, 1)


# ---------------------------------------------------------------------------
# Pass 0: Foundation globals, analytics lockdown, and standalone bugfixes
# ---------------------------------------------------------------------------


def _patch_system_global(source: str) -> str:
    """Add NO_SCALE widescreen viewport state, Global.uiRoot, and live trainer flags."""
    source = _replace_exact(
        source,
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.Stage;\n",
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.Sprite;\n"
        "   import flash.display.Stage;\n"
        "   import flash.display.StageAlign;\n"
        "   import flash.display.StageScaleMode;\n",
        "system.Global imports",
    )
    old_body = (
        "      private static var _stage:Stage;\n"
        "      \n"
        "      private static var _main:DisplayObjectContainer;\n"
        "      \n"
        "      public function Global()\n"
        "      {\n"
        "         super();\n"
        "      }\n"
        "      \n"
        "      public static function get stage() : Stage\n"
        "      {\n"
        "         return _stage;\n"
        "      }\n"
        "      \n"
        "      public static function get main() : DisplayObjectContainer\n"
        "      {\n"
        "         return _main;\n"
        "      }\n"
        "      \n"
        "      public static function set stage(p:Stage) : void\n"
        "      {\n"
        "         _stage = p;\n"
        "      }\n"
        "      \n"
        "      public static function set main(p:DisplayObjectContainer) : void\n"
        "      {\n"
        "         _main = p;\n"
        "      }"
    )
    new_body = (
        "      private static var _stage:Stage;\n"
        "      \n"
        "      private static var _main:DisplayObjectContainer;\n"
        "      \n"
        "      private static var _uiRoot:Sprite;\n"
        "      \n"
        "      private static var _widescreen:Boolean = true;\n"
        "      \n"
        "      private static var _viewWidth:Number = 800;\n"
        "      \n"
        "      private static var _viewScale:Number = 1;\n"
        "      \n"
        "      private static var _viewportX:Number = 0;\n"
        "      \n"
        "      private static var _viewportY:Number = 0;\n"
        "      \n"
        "      private static var _centerOffsetX:Number = 0;\n"
        "      \n"
        "      public static var godMode:Boolean = false;\n"
        "      \n"
        "      public static var infiniteAmmo:Boolean = false;\n"
        "      \n"
        "      public static var infiniteStamina:Boolean = false;\n"
        "      \n"
        "      public static var scrollTempo:Number = 1;\n"
        "      \n"
        "      public function Global()\n"
        "      {\n"
        "         super();\n"
        "      }\n"
        "      \n"
        "      public static function initViewport() : void\n"
        "      {\n"
        "         if(_uiRoot == null)\n"
        "         {\n"
        "            _uiRoot = new Sprite();\n"
        "            _uiRoot.mouseEnabled = false;\n"
        "         }\n"
        "         if(_stage != null)\n"
        "         {\n"
        "            if(!_stage.contains(_uiRoot))\n"
        "            {\n"
        "               _stage.addChild(_uiRoot);\n"
        "            }\n"
        "            _stage.scaleMode = _widescreen ? StageScaleMode.NO_SCALE : StageScaleMode.SHOW_ALL;\n"
        '            _stage.align = _widescreen ? StageAlign.TOP_LEFT : "";\n'
        "         }\n"
        "         updateViewport();\n"
        "      }\n"
        "      \n"
        "      public static function updateViewport() : void\n"
        "      {\n"
        "         var sw:Number = NaN;\n"
        "         var sh:Number = NaN;\n"
        "         var barH:Number = NaN;\n"
        "         var barW:Number = NaN;\n"
        "         if(_stage == null || _main == null)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         if(_uiRoot != null)\n"
        "         {\n"
        "            if(!_stage.contains(_uiRoot))\n"
        "            {\n"
        "               _stage.addChild(_uiRoot);\n"
        "            }\n"
        "            if(_stage.numChildren > 1 && _stage.getChildIndex(_uiRoot) != 1)\n"
        "            {\n"
        "               _stage.setChildIndex(_uiRoot,1);\n"
        "            }\n"
        "         }\n"
        "         sw = _stage.stageWidth;\n"
        "         sh = _stage.stageHeight;\n"
        "         if(!_widescreen || sw <= 0 || sh <= 0)\n"
        "         {\n"
        "            _viewScale = 1;\n"
        "            _viewWidth = 800;\n"
        "            _viewportX = 0;\n"
        "            _viewportY = 0;\n"
        "            _centerOffsetX = 0;\n"
        "         }\n"
        "         else if(sw / sh >= 800 / 600)\n"
        "         {\n"
        "            _viewScale = sh / 600;\n"
        "            _viewWidth = Math.min(2400,Math.max(800,Math.ceil(sw / _viewScale)));\n"
        "            _viewportX = Math.floor((sw - _viewWidth * _viewScale) * 0.5);\n"
        "            _viewportY = 0;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            _viewScale = Math.min(sw / 800,sh / 600);\n"
        "            _viewWidth = 800;\n"
        "            _viewportX = Math.floor((sw - 800 * _viewScale) * 0.5);\n"
        "            _viewportY = Math.floor((sh - 600 * _viewScale) * 0.5);\n"
        "         }\n"
        "         _centerOffsetX = (_viewWidth - 800) * 0.5;\n"
        "         _main.scaleX = _viewScale;\n"
        "         _main.scaleY = _viewScale;\n"
        "         _main.x = _viewportX;\n"
        "         _main.y = _viewportY;\n"
        "         if(_uiRoot != null)\n"
        "         {\n"
        "            _uiRoot.scaleX = _viewScale;\n"
        "            _uiRoot.scaleY = _viewScale;\n"
        "            _uiRoot.x = _viewportX;\n"
        "            _uiRoot.y = _viewportY;\n"
        "            _uiRoot.graphics.clear();\n"
        "            if(_viewportY > 0 && _viewScale > 0)\n"
        "            {\n"
        "               barH = Math.ceil(_viewportY / _viewScale) + 20;\n"
        "               _uiRoot.graphics.beginFill(657672,1);\n"
        "               _uiRoot.graphics.drawRect(-200,-barH,_viewWidth + 400,barH);\n"
        "               _uiRoot.graphics.drawRect(-200,600,_viewWidth + 400,barH);\n"
        "               _uiRoot.graphics.endFill();\n"
        "            }\n"
        "            if(_viewportX > 0 && _viewScale > 0)\n"
        "            {\n"
        "               barW = Math.ceil(_viewportX / _viewScale) + 20;\n"
        "               _uiRoot.graphics.beginFill(657672,1);\n"
        "               _uiRoot.graphics.drawRect(-barW,-200,barW,1000);\n"
        "               _uiRoot.graphics.drawRect(_viewWidth,-200,barW,1000);\n"
        "               _uiRoot.graphics.endFill();\n"
        "            }\n"
        "         }\n"
        "         if(_main is Sprite)\n"
        "         {\n"
        "            Sprite(_main).graphics.clear();\n"
        "            Sprite(_main).graphics.beginFill(657672,1);\n"
        "            Sprite(_main).graphics.drawRect(-2000,-2000,_viewWidth + 4000,4600);\n"
        "            Sprite(_main).graphics.endFill();\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public static function get stage() : Stage\n"
        "      {\n"
        "         return _stage;\n"
        "      }\n"
        "      \n"
        "      public static function get main() : DisplayObjectContainer\n"
        "      {\n"
        "         return _main;\n"
        "      }\n"
        "      \n"
        "      public static function get uiRoot() : Sprite\n"
        "      {\n"
        "         return _uiRoot;\n"
        "      }\n"
        "      \n"
        "      public static function get widescreen() : Boolean\n"
        "      {\n"
        "         return _widescreen;\n"
        "      }\n"
        "      \n"
        "      public static function set widescreen(p:Boolean) : void\n"
        "      {\n"
        "         _widescreen = p;\n"
        "         if(_stage != null)\n"
        "         {\n"
        "            _stage.scaleMode = _widescreen ? StageScaleMode.NO_SCALE : StageScaleMode.SHOW_ALL;\n"
        '            _stage.align = _widescreen ? StageAlign.TOP_LEFT : "";\n'
        "         }\n"
        "         updateViewport();\n"
        "      }\n"
        "      \n"
        "      public static function get viewWidth() : Number\n"
        "      {\n"
        "         return _viewWidth;\n"
        "      }\n"
        "      \n"
        "      public static function get viewScale() : Number\n"
        "      {\n"
        "         return _viewScale;\n"
        "      }\n"
        "      \n"
        "      public static function get viewportX() : Number\n"
        "      {\n"
        "         return _viewportX;\n"
        "      }\n"
        "      \n"
        "      public static function get viewportY() : Number\n"
        "      {\n"
        "         return _viewportY;\n"
        "      }\n"
        "      \n"
        "      public static function get centerOffsetX() : Number\n"
        "      {\n"
        "         return _centerOffsetX;\n"
        "      }\n"
        "      \n"
        "      public static function set stage(p:Stage) : void\n"
        "      {\n"
        "         _stage = p;\n"
        "      }\n"
        "      \n"
        "      public static function set main(p:DisplayObjectContainer) : void\n"
        "      {\n"
        "         _main = p;\n"
        "      }"
    )
    return _replace_exact(source, old_body, new_body, "system.Global body")


def _patch_ga_javascript_proxy(source: str) -> str:
    """Disable legacy Google Analytics ExternalInterface bridge completely."""
    return (
        "package com.google.analytics.external\n"
        "{\n"
        "   import com.google.analytics.debug.DebugConfiguration;\n"
        "   \n"
        "   public class JavascriptProxy\n"
        "   {\n"
        "      \n"
        "      public static var hasProperty_js:XML = <script/>;\n"
        "      \n"
        "      public static var setProperty_js:XML = <script/>;\n"
        "      \n"
        "      public static var setPropertyRef_js:XML = <script/>;\n"
        "      \n"
        "      private var _notAvailableWarning:Boolean = true;\n"
        "      \n"
        "      private var _debug:DebugConfiguration;\n"
        "      \n"
        "      public function JavascriptProxy(debug:DebugConfiguration)\n"
        "      {\n"
        "         super();\n"
        "         _debug = debug;\n"
        "      }\n"
        "      \n"
        "      public function getProperty(name:String) : *\n"
        "      {\n"
        "         return null;\n"
        "      }\n"
        "      \n"
        "      public function hasProperty(path:String) : Boolean\n"
        "      {\n"
        "         return false;\n"
        "      }\n"
        "      \n"
        "      public function setProperty(path:String, value:*) : void\n"
        "      {\n"
        "      }\n"
        "      \n"
        "      public function executeBlock(data:String) : void\n"
        "      {\n"
        "      }\n"
        "      \n"
        "      public function getPropertyString(name:String) : String\n"
        "      {\n"
        "         return null;\n"
        "      }\n"
        "      \n"
        "      public function setPropertyByReference(path:String, target:String) : void\n"
        "      {\n"
        "      }\n"
        "      \n"
        "      public function call(functionName:String, ... args) : *\n"
        "      {\n"
        "         return null;\n"
        "      }\n"
        "      \n"
        "      public function isAvailable() : Boolean\n"
        "      {\n"
        "         return false;\n"
        "      }\n"
        "   }\n"
        "}\n"
    )


def _patch_sounds_soundmax(source: str) -> str:
    """P2: Guard null SoundChannel in _checkEnd() and fix Tween listener cleanup in _endFade()."""
    old_check_end = (
        "            this._channel = play(this._startTime,0,this._mixer);\n"
        "            this._channel.addEventListener(Event.SOUND_COMPLETE,this._checkEnd);"
    )
    new_check_end = (
        "            this._channel = play(this._startTime,0,this._mixer);\n"
        "            if(this._channel)\n"
        "            {\n"
        "               this._channel.addEventListener(Event.SOUND_COMPLETE,this._checkEnd);\n"
        "            }"
    )
    source = _replace_exact(
        source, old_check_end, new_check_end, "sounds.SoundMax._checkEnd"
    )

    old_end_fade = (
        "         this._tween.removeEventListener(Event.ENTER_FRAME,this._applyFade);\n"
        "         this._tween = null;"
    )
    new_end_fade = (
        "         if(this._tween)\n"
        "         {\n"
        "            this._tween.removeEventListener(TweenEvent.MOTION_CHANGE,this._applyFade);\n"
        "            this._tween.removeEventListener(TweenEvent.MOTION_FINISH,this._endFade);\n"
        "            this._tween = null;\n"
        "         }\n"
        "         this._isFading = false;"
    )
    return _replace_exact(
        source, old_end_fade, new_end_fade, "sounds.SoundMax._endFade"
    )


def _patch_button_fb_share(source: str) -> str:
    """P3 + Ad-strip: Keep _blank safety on _openPage, hide ButtonFbShare, and disable Facebook share click."""
    source = _replace_exact(
        source,
        "   import flash.events.MouseEvent;\n",
        "   import flash.events.Event;\n"
        "   import flash.events.MouseEvent;\n",
        "interfaces.ButtonFbShare imports",
    )
    old_body = (
        "      public function ButtonFbShare()\n"
        "      {\n"
        "         super();\n"
        "      }\n"
        "      \n"
        '      private static function _openPage(url:String, linkWindow:String = "_blank", popUpDimensions:Array = null) : void\n'
        "      {\n"
        "         navigateToURL(new URLRequest(url));\n"
        "      }\n"
        "      \n"
        "      override protected function _click(e:MouseEvent) : void\n"
        "      {\n"
        "         super._click(e);\n"
        '         _openPage("http://www.facebook.com/share.php?u=" + escape(this._link),"_popup");\n'
        "      }"
    )
    new_body = (
        "      public function ButtonFbShare()\n"
        "      {\n"
        "         super();\n"
        "         visible = false;\n"
        "         mouseEnabled = false;\n"
        "         mouseChildren = false;\n"
        "         buttonMode = false;\n"
        "         enabled = false;\n"
        "         this._removeListeners();\n"
        "      }\n"
        "      \n"
        '      private static function _openPage(url:String, linkWindow:String = "_blank", popUpDimensions:Array = null) : void\n'
        "      {\n"
        '         navigateToURL(new URLRequest(url),"_blank");\n'
        "      }\n"
        "      \n"
        "      override protected function _addListeners(e:Event = null) : void\n"
        "      {\n"
        "         visible = false;\n"
        "         mouseEnabled = false;\n"
        "         mouseChildren = false;\n"
        "         buttonMode = false;\n"
        "         enabled = false;\n"
        "      }\n"
        "      \n"
        "      override protected function _click(e:MouseEvent) : void\n"
        "      {\n"
        "      }"
    )
    return _replace_exact(
        source, old_body, new_body, "interfaces.ButtonFbShare hide & strip"
    )


def _patch_not_doppler_button(source: str) -> str:
    """S1: Replace Preloader NotDoppler plaque with Duke Nguyen sponsor plaque; hide all other instances."""
    return (
        "package logos\n"
        "{\n"
        "   import flash.display.DisplayObject;\n"
        "   import flash.display.GradientType;\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.display.Sprite;\n"
        "   import flash.events.Event;\n"
        "   import flash.events.MouseEvent;\n"
        "   import flash.filters.DropShadowFilter;\n"
        "   import flash.geom.Matrix;\n"
        "   import flash.net.URLRequest;\n"
        "   import flash.net.navigateToURL;\n"
        "   import flash.text.TextField;\n"
        "   import flash.text.TextFormat;\n"
        "   import flash.text.TextFormatAlign;\n"
        "   import flash.utils.getQualifiedClassName;\n"
        "   \n"
        "   public class NotDopplerButton extends MovieClip\n"
        "   {\n"
        "      \n"
        '      private static const SPONSOR_URL:String = "https://anhducad1111.github.io";\n'
        "      \n"
        "      private var _plaque:Sprite = null;\n"
        "      \n"
        "      private var _hoverOverlay:Sprite = null;\n"
        "      \n"
        "      public function NotDopplerButton()\n"
        "      {\n"
        "         super();\n"
        "         this._clearOriginalChildren();\n"
        "         visible = false;\n"
        "         mouseEnabled = false;\n"
        "         mouseChildren = false;\n"
        "         buttonMode = false;\n"
        "         this.addEventListener(Event.ADDED_TO_STAGE,this._configure,false,0,true);\n"
        "         if(parent != null)\n"
        "         {\n"
        "            this._configure();\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _clearOriginalChildren() : void\n"
        "      {\n"
        "         var i:int = numChildren - 1;\n"
        "         var ch:DisplayObject = null;\n"
        "         while(i >= 0)\n"
        "         {\n"
        "            ch = getChildAt(i);\n"
        "            if(ch != this._plaque)\n"
        "            {\n"
        "               ch.visible = false;\n"
        "               removeChildAt(i);\n"
        "            }\n"
        "            i--;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _isPreloaderPlaque() : Boolean\n"
        "      {\n"
        "         var cls:String = getQualifiedClassName(this);\n"
        '         var pCls:String = parent != null ? getQualifiedClassName(parent) : "";\n'
        '         return cls == "notDopplerLogoLink" && pCls == "interfaces::Preloader";\n'
        "      }\n"
        "      \n"
        "      private function _configure(e:Event = null) : void\n"
        "      {\n"
        "         this._clearOriginalChildren();\n"
        "         if(this._isPreloaderPlaque())\n"
        "         {\n"
        "            this._buildSponsorPlaque();\n"
        "            visible = true;\n"
        "            mouseEnabled = true;\n"
        "            mouseChildren = false;\n"
        "            buttonMode = true;\n"
        "            useHandCursor = true;\n"
        "            this.removeEventListener(MouseEvent.CLICK,this._navigateTo);\n"
        "            this.removeEventListener(MouseEvent.ROLL_OVER,this._onHoverOver);\n"
        "            this.removeEventListener(MouseEvent.ROLL_OUT,this._onHoverOut);\n"
        "            this.addEventListener(MouseEvent.CLICK,this._navigateTo,false,0,true);\n"
        "            this.addEventListener(MouseEvent.ROLL_OVER,this._onHoverOver,false,0,true);\n"
        "            this.addEventListener(MouseEvent.ROLL_OUT,this._onHoverOut,false,0,true);\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            visible = false;\n"
        "            mouseEnabled = false;\n"
        "            mouseChildren = false;\n"
        "            buttonMode = false;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _buildSponsorPlaque() : void\n"
        "      {\n"
        "         var bgMat:Matrix = null;\n"
        "         var textLayer:Sprite = null;\n"
        "         var titleFmt:TextFormat = null;\n"
        "         var titleTf:TextField = null;\n"
        "         var subFmt:TextFormat = null;\n"
        "         var subTf:TextField = null;\n"
        "         if(this._plaque != null)\n"
        "         {\n"
        "            if(!contains(this._plaque))\n"
        "            {\n"
        "               addChild(this._plaque);\n"
        "            }\n"
        "            return;\n"
        "         }\n"
        "         this._plaque = new Sprite();\n"
        "         this._plaque.mouseEnabled = false;\n"
        "         this._plaque.mouseChildren = false;\n"
        "         bgMat = new Matrix();\n"
        "         bgMat.createGradientBox(200,100,Math.PI * 0.5,-100,-50);\n"
        "         this._plaque.graphics.beginGradientFill(GradientType.LINEAR,[2367259,1512465,920586],[1,1,1],[0,128,255],bgMat);\n"
        "         this._plaque.graphics.drawRect(-100,-50,200,100);\n"
        "         this._plaque.graphics.endFill();\n"
        "         this._plaque.graphics.beginFill(4668463,0.45);\n"
        "         this._plaque.graphics.drawRect(-99,-49,198,2);\n"
        "         this._plaque.graphics.endFill();\n"
        "         this._plaque.graphics.beginFill(328707,0.75);\n"
        "         this._plaque.graphics.drawRect(-99,47,198,2);\n"
        "         this._plaque.graphics.endFill();\n"
        "         this._plaque.graphics.beginFill(13146940,0.06);\n"
        "         this._plaque.graphics.drawRect(-95,-45,190,42);\n"
        "         this._plaque.graphics.endFill();\n"
        "         this._plaque.graphics.lineStyle(1.5,13213252,0.95);\n"
        "         this._plaque.graphics.drawRect(-95.5,-45.5,191,91);\n"
        "         this._plaque.graphics.lineStyle(0.75,9202474,0.8);\n"
        "         this._plaque.graphics.drawRect(-91.5,-41.5,183,83);\n"
        "         this._plaque.graphics.lineStyle(0.6,3812114,0.9);\n"
        "         this._plaque.graphics.beginFill(13213252,0.95);\n"
        "         this._plaque.graphics.drawCircle(-86.5,-36.5,1.8);\n"
        "         this._plaque.graphics.drawCircle(86.5,-36.5,1.8);\n"
        "         this._plaque.graphics.drawCircle(-86.5,36.5,1.8);\n"
        "         this._plaque.graphics.drawCircle(86.5,36.5,1.8);\n"
        "         this._plaque.graphics.endFill();\n"
        "         this._plaque.graphics.lineStyle(0.85,12095032,0.85);\n"
        "         this._plaque.graphics.moveTo(-60,6);\n"
        "         this._plaque.graphics.lineTo(-6,6);\n"
        "         this._plaque.graphics.moveTo(6,6);\n"
        "         this._plaque.graphics.lineTo(60,6);\n"
        "         this._plaque.graphics.lineStyle();\n"
        "         this._plaque.graphics.beginFill(14727260,0.95);\n"
        "         this._plaque.graphics.moveTo(0,3);\n"
        "         this._plaque.graphics.lineTo(3.5,6);\n"
        "         this._plaque.graphics.lineTo(0,9);\n"
        "         this._plaque.graphics.lineTo(-3.5,6);\n"
        "         this._plaque.graphics.lineTo(0,3);\n"
        "         this._plaque.graphics.endFill();\n"
        "         textLayer = new Sprite();\n"
        "         textLayer.scaleX = 0.5;\n"
        "         textLayer.scaleY = 0.5;\n"
        "         textLayer.mouseEnabled = false;\n"
        "         textLayer.mouseChildren = false;\n"
        '         titleFmt = new TextFormat("_sans",34,16114616,true);\n'
        "         titleFmt.align = TextFormatAlign.CENTER;\n"
        "         titleFmt.letterSpacing = 2.5;\n"
        "         titleTf = new TextField();\n"
        "         titleTf.defaultTextFormat = titleFmt;\n"
        '         titleTf.text = "DUKE NGUYEN";\n'
        "         titleTf.selectable = false;\n"
        "         titleTf.mouseEnabled = false;\n"
        "         titleTf.multiline = false;\n"
        "         titleTf.wordWrap = false;\n"
        "         titleTf.x = -182;\n"
        "         titleTf.y = -52;\n"
        "         titleTf.width = 364;\n"
        "         titleTf.height = 48;\n"
        "         titleTf.filters = [new DropShadowFilter(2,90,0,0.9,3,3,1.5,2)];\n"
        "         textLayer.addChild(titleTf);\n"
        '         subFmt = new TextFormat("_sans",15,13412187,true);\n'
        "         subFmt.align = TextFormatAlign.CENTER;\n"
        "         subFmt.letterSpacing = 0.4;\n"
        "         subTf = new TextField();\n"
        "         subTf.defaultTextFormat = subFmt;\n"
        '         subTf.text = "anhducad1111  " + String.fromCharCode(8226) + "  Firmware & Systems";\n'
        "         subTf.selectable = false;\n"
        "         subTf.mouseEnabled = false;\n"
        "         subTf.multiline = false;\n"
        "         subTf.wordWrap = false;\n"
        "         subTf.x = -182;\n"
        "         subTf.y = 32;\n"
        "         subTf.width = 364;\n"
        "         subTf.height = 30;\n"
        "         subTf.filters = [new DropShadowFilter(1.5,90,0,0.85,2,2,1.2,2)];\n"
        "         textLayer.addChild(subTf);\n"
        "         this._plaque.addChild(textLayer);\n"
        "         this._hoverOverlay = new Sprite();\n"
        "         this._hoverOverlay.mouseEnabled = false;\n"
        "         this._hoverOverlay.graphics.beginFill(15254378,0.1);\n"
        "         this._hoverOverlay.graphics.drawRect(-95.5,-45.5,191,91);\n"
        "         this._hoverOverlay.graphics.endFill();\n"
        "         this._hoverOverlay.graphics.lineStyle(1.75,16112011,0.98);\n"
        "         this._hoverOverlay.graphics.drawRect(-95.5,-45.5,191,91);\n"
        "         this._hoverOverlay.alpha = 0;\n"
        "         this._plaque.addChild(this._hoverOverlay);\n"
        "         addChild(this._plaque);\n"
        "      }\n"
        "      \n"
        "      private function _onHoverOver(e:MouseEvent) : void\n"
        "      {\n"
        "         if(this._hoverOverlay != null)\n"
        "         {\n"
        "            this._hoverOverlay.alpha = 1;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _onHoverOut(e:MouseEvent) : void\n"
        "      {\n"
        "         if(this._hoverOverlay != null)\n"
        "         {\n"
        "            this._hoverOverlay.alpha = 0;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _navigateTo(e:MouseEvent) : void\n"
        "      {\n"
        "         try\n"
        "         {\n"
        '            navigateToURL(new URLRequest(SPONSOR_URL),"_blank");\n'
        "         }\n"
        "         catch(err:Error)\n"
        "         {\n"
        "         }\n"
        "      }\n"
        "   }\n"
        "}\n"
    )


def _patch_button_ext_link(source: str) -> str:
    """S2: Hide all external social link buttons and disable outbound navigation while keeping SaveManager API."""
    old_ctor = (
        "      public function ButtonExtLink()\n"
        "      {\n"
        "         super();\n"
        "         this.addEventListener(Event.ENTER_FRAME,this._init);\n"
        "         this.addEventListener(Event.ADDED_TO_STAGE,this._update);\n"
        "      }"
    )
    new_ctor = (
        "      public function ButtonExtLink()\n"
        "      {\n"
        "         super();\n"
        "         visible = false;\n"
        "         mouseEnabled = false;\n"
        "         mouseChildren = false;\n"
        "         buttonMode = false;\n"
        "         enabled = false;\n"
        "         this._removeListeners();\n"
        "      }\n"
        "      \n"
        "      override protected function _addListeners(e:Event = null) : void\n"
        "      {\n"
        "         visible = false;\n"
        "         mouseEnabled = false;\n"
        "         mouseChildren = false;\n"
        "         buttonMode = false;\n"
        "         enabled = false;\n"
        "      }"
    )
    source = _replace_exact(source, old_ctor, new_ctor, "interfaces.ButtonExtLink ctor")
    old_click = (
        "      override protected function _click(e:MouseEvent) : void\n"
        "      {\n"
        "         var url:String = null;\n"
        "         super._click(e);\n"
        '         GATracking.trackEvent("Click Link",this._id);\n'
        '         if(this._campaignSrc == "")\n'
        "         {\n"
        "            url = this._link;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            url = getUrlCampaign(this._campaignSrc,this._link);\n"
        "         }\n"
        '         navigateToURL(new URLRequest(url),"_blank");\n'
        "         TweenLite.delayedCall(30 * 6,this._activateState,null,true);\n"
        "      }"
    )
    new_click = (
        "      override protected function _click(e:MouseEvent) : void\n"
        "      {\n"
        "      }"
    )
    return _replace_exact(source, old_click, new_click, "interfaces.ButtonExtLink._click")


def _patch_context_menu_manager(source: str) -> str:
    """S4: Replace NotDoppler right-click menu item with SoulGame Studio credit and Duke Nguyen links."""
    return (
        "package src.system\n"
        "{\n"
        "   import flash.events.ContextMenuEvent;\n"
        "   import flash.net.URLRequest;\n"
        "   import flash.net.navigateToURL;\n"
        "   import flash.ui.ContextMenu;\n"
        "   import flash.ui.ContextMenuItem;\n"
        "   import system.Global;\n"
        "   \n"
        "   public class ContextMenuManager\n"
        "   {\n"
        "      \n"
        "      private static var _myMenu:ContextMenu = new ContextMenu();\n"
        "      \n"
        '      private static var _creditSoulGame:ContextMenuItem = new ContextMenuItem("Rogue Soul 2 - Developed by SoulGame Studio",false,false);\n'
        "      \n"
        '      private static var _dukePortfolio:ContextMenuItem = new ContextMenuItem("Sponsored by Duke Nguyen (anhducad1111)",true,true);\n'
        "      \n"
        '      private static var _dukeGithub:ContextMenuItem = new ContextMenuItem("GitHub - github.com/anhducad1111",false,true);\n'
        "      \n"
        "      public function ContextMenuManager()\n"
        "      {\n"
        "         super();\n"
        "      }\n"
        "      \n"
        "      public static function initialize() : void\n"
        "      {\n"
        "         _myMenu.hideBuiltInItems();\n"
        "         _myMenu.customItems.push(_creditSoulGame);\n"
        "         _myMenu.customItems.push(_dukePortfolio);\n"
        "         _myMenu.customItems.push(_dukeGithub);\n"
        "         Global.main.contextMenu = _myMenu;\n"
        "         _dukePortfolio.addEventListener(ContextMenuEvent.MENU_ITEM_SELECT,_openDukePortfolio);\n"
        "         _dukeGithub.addEventListener(ContextMenuEvent.MENU_ITEM_SELECT,_openDukeGithub);\n"
        "      }\n"
        "      \n"
        "      private static function _openDukePortfolio(e:ContextMenuEvent) : void\n"
        "      {\n"
        "         try\n"
        "         {\n"
        '            navigateToURL(new URLRequest("https://anhducad1111.github.io"),"_blank");\n'
        "         }\n"
        "         catch(err:Error)\n"
        "         {\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _openDukeGithub(e:ContextMenuEvent) : void\n"
        "      {\n"
        "         try\n"
        "         {\n"
        '            navigateToURL(new URLRequest("https://github.com/anhducad1111"),"_blank");\n'
        "         }\n"
        "         catch(err:Error)\n"
        "         {\n"
        "         }\n"
        "      }\n"
        "   }\n"
        "}\n"
    )


def _patch_screen_title_buttons2(source: str) -> str:
    """S3: Hide Facebook/Twitter buttons and orphaned MoreGames barrel on ScreenTitleButtons2 while keeping SoulGame logo."""
    old_ctor = (
        "      public function ScreenTitleButtons2()\n"
        "      {\n"
        "         super();\n"
        "         this.__setProp___id187__titleButtons2_Calque1_0();\n"
        "         this.__setProp___id188__titleButtons2_Calque1_0();\n"
        "      }"
    )
    new_ctor = (
        "      public function ScreenTitleButtons2()\n"
        "      {\n"
        "         var i:int = 0;\n"
        "         var ch:DisplayObject = null;\n"
        "         super();\n"
        "         this.__setProp___id187__titleButtons2_Calque1_0();\n"
        "         this.__setProp___id188__titleButtons2_Calque1_0();\n"
        "         if(this.__id187_ != null)\n"
        "         {\n"
        "            this.__id187_.visible = false;\n"
        "            this.__id187_.mouseEnabled = false;\n"
        "            this.__id187_.mouseChildren = false;\n"
        "         }\n"
        "         if(this.__id188_ != null)\n"
        "         {\n"
        "            this.__id188_.visible = false;\n"
        "            this.__id188_.mouseEnabled = false;\n"
        "            this.__id188_.mouseChildren = false;\n"
        "         }\n"
        "         for(i = 0; i < numChildren; i++)\n"
        "         {\n"
        "            ch = getChildAt(i);\n"
        "            if(ch is Sprite && ch.x > 650 && ch.y > 500)\n"
        "            {\n"
        "               ch.visible = false;\n"
        "               Sprite(ch).mouseEnabled = false;\n"
        "               Sprite(ch).mouseChildren = false;\n"
        "            }\n"
        "         }\n"
        "      }"
    )
    source = _replace_exact(source, old_ctor, new_ctor, "ScreenTitleButtons2 ctor")
    source = _replace_exact(
        source,
        '         this.__id187_.link = "https://www.facebook.com/pages/SoulGame/266899053408193";',
        '         this.__id187_.link = "";',
        "ScreenTitleButtons2 fb link",
    )
    return _replace_exact(
        source,
        '         this.__id188_.link = "https://twitter.com/soulgameStudio";',
        '         this.__id188_.link = "";',
        "ScreenTitleButtons2 tw link",
    )


def _patch_texts_survival_tooltips(source: str) -> str:
    """P5: Fix off-by-one Survival trophy threshold indices (1..4 instead of 0..3)."""
    old_block = (
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore0","Get " + SurvivalStats.TROPHY_SCORE[0] + " to unlock the Bronze trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore1","Get " + SurvivalStats.TROPHY_SCORE[1] + " to unlock the Silver trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore2","Get " + SurvivalStats.TROPHY_SCORE[2] + " to unlock the Gold trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore3","Get " + SurvivalStats.TROPHY_SCORE[3] + " to unlock the Platinum trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance0","Run " + SurvivalStats.TROPHY_DISTANCE[0] + "m to unlock the Bronze trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance1","Run " + SurvivalStats.TROPHY_DISTANCE[1] + "m to unlock the Silver trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance2","Run " + SurvivalStats.TROPHY_DISTANCE[2] + "m to unlock the Gold trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance3","Run " + SurvivalStats.TROPHY_DISTANCE[3] + "m to unlock the Platinum trophy.");'
    )
    new_block = (
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore0","Get " + SurvivalStats.TROPHY_SCORE[1] + " to unlock the Bronze trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore1","Get " + SurvivalStats.TROPHY_SCORE[2] + " to unlock the Silver trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore2","Get " + SurvivalStats.TROPHY_SCORE[3] + " to unlock the Gold trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalScore3","Get " + SurvivalStats.TROPHY_SCORE[4] + " to unlock the Platinum trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance0","Run " + SurvivalStats.TROPHY_DISTANCE[1] + "m to unlock the Bronze trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance1","Run " + SurvivalStats.TROPHY_DISTANCE[2] + "m to unlock the Silver trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance2","Run " + SurvivalStats.TROPHY_DISTANCE[3] + "m to unlock the Gold trophy.");\n'
        '         TextLanguage.addTextEN("tooltipbestSurvivalDistance3","Run " + SurvivalStats.TROPHY_DISTANCE[4] + "m to unlock the Platinum trophy.");'
    )
    return _replace_exact(
        source, old_block, new_block, "src.interfaces.Texts survival tooltips"
    )


# ---------------------------------------------------------------------------
# Pass 1: Classes consuming Global.* and exposing new layout/trainer helpers
# ---------------------------------------------------------------------------


def _patch_utils_service(source: str) -> str:
    """P1 + Widescreen: Pure AS3 currency formatter, uiRoot-aware cleanContainer, main/uiRoot-bounded x/y."""
    source = _replace_exact(
        source,
        "   import flash.globalization.*;\n",
        "",
        "utils.Service globalization import",
    )
    source = _replace_exact(
        source,
        '      private static var _cf:CurrencyFormatter = new CurrencyFormatter("en-US");\n'
        "      \n"
        "      _cf.fractionalDigits = 0;\n"
        "      \n",
        "",
        "utils.Service _cf static initializer",
    )
    old_clean = (
        "      public static function cleanContainer(pDOC:DisplayObjectContainer, pFromIndex:uint) : void\n"
        "      {\n"
        "         while(pDOC.numChildren > pFromIndex)\n"
        "         {\n"
        "            pDOC.removeChildAt(pFromIndex);\n"
        "         }\n"
        "      }"
    )
    new_clean = (
        "      public static function cleanContainer(pDOC:DisplayObjectContainer, pFromIndex:uint) : void\n"
        "      {\n"
        "         if(pDOC == Global.stage && pFromIndex == 1 && Global.uiRoot != null)\n"
        "         {\n"
        "            cleanContainer(Global.uiRoot,0);\n"
        "            pFromIndex = 2;\n"
        "         }\n"
        "         while(pDOC.numChildren > pFromIndex)\n"
        "         {\n"
        "            pDOC.removeChildAt(pFromIndex);\n"
        "         }\n"
        "      }"
    )
    source = _replace_exact(source, old_clean, new_clean, "utils.Service.cleanContainer")

    old_fn = (
        "      public static function formatUsCurrency(pValue:int) : String\n"
        "      {\n"
        "         var value:String = _cf.format(pValue,true);\n"
        "         return value.slice(1,value.length);\n"
        "      }"
    )
    new_fn = (
        "      public static function formatUsCurrency(pValue:int) : String\n"
        "      {\n"
        "         var negative:Boolean = pValue < 0;\n"
        "         var raw:String = String(pValue);\n"
        "         if(negative)\n"
        "         {\n"
        "            raw = raw.slice(1);\n"
        "         }\n"
        '         var result:String = "";\n'
        "         var len:int = raw.length;\n"
        "         var i:int = 0;\n"
        "         while(i < len)\n"
        "         {\n"
        "            if(i > 0 && (len - i) % 3 == 0)\n"
        "            {\n"
        '               result += ",";\n'
        "            }\n"
        "            result += raw.charAt(i);\n"
        "            i++;\n"
        "         }\n"
        '         return negative ? "-" + result : result;\n'
        "      }"
    )
    source = _replace_exact(source, old_fn, new_fn, "utils.Service.formatUsCurrency")

    old_xy = (
        "      public static function x(pDOC:DisplayObjectContainer) : Number\n"
        "      {\n"
        "         var xTemp:Number = pDOC.x;\n"
        "         while(Boolean(pDOC) && Boolean(pDOC.parent) && !(pDOC.parent is Stage))\n"
        "         {\n"
        "            xTemp += pDOC.parent.x;\n"
        "            pDOC = pDOC.parent;\n"
        "         }\n"
        "         return xTemp;\n"
        "      }\n"
        "      \n"
        "      public static function y(pDOC:DisplayObjectContainer) : Number\n"
        "      {\n"
        "         var yTemp:Number = pDOC.y;\n"
        "         while(Boolean(pDOC) && Boolean(pDOC.parent) && !(pDOC.parent is Stage))\n"
        "         {\n"
        "            yTemp += pDOC.parent.y;\n"
        "            pDOC = pDOC.parent;\n"
        "         }\n"
        "         return yTemp;\n"
        "      }"
    )
    new_xy = (
        "      public static function x(pDOC:DisplayObjectContainer) : Number\n"
        "      {\n"
        "         var xTemp:Number = pDOC.x;\n"
        "         while(Boolean(pDOC) && Boolean(pDOC.parent) && !(pDOC.parent is Stage) && pDOC.parent != Global.main && pDOC.parent != Global.uiRoot)\n"
        "         {\n"
        "            xTemp += pDOC.parent.x;\n"
        "            pDOC = pDOC.parent;\n"
        "         }\n"
        "         return xTemp;\n"
        "      }\n"
        "      \n"
        "      public static function y(pDOC:DisplayObjectContainer) : Number\n"
        "      {\n"
        "         var yTemp:Number = pDOC.y;\n"
        "         while(Boolean(pDOC) && Boolean(pDOC.parent) && !(pDOC.parent is Stage) && pDOC.parent != Global.main && pDOC.parent != Global.uiRoot)\n"
        "         {\n"
        "            yTemp += pDOC.parent.y;\n"
        "            pDOC = pDOC.parent;\n"
        "         }\n"
        "         return yTemp;\n"
        "      }"
    )
    return _replace_exact(source, old_xy, new_xy, "utils.Service.x/y")


def _patch_system_gamecore(source: str) -> str:
    """Anchor Global.main at (Global.viewportX, Global.viewportY) on game start."""
    return _replace_exact(
        source,
        "         Global.main.x = 0;\n"
        "         Global.main.y = 0;",
        "         Global.main.x = Global.viewportX;\n"
        "         Global.main.y = Global.viewportY;",
        "system.GameCore._initialize main anchor",
    )


def _patch_effects_effects(source: str) -> str:
    """Fix pTarget.y = pX bug and anchor/scale Global.main shake by Global.viewScale."""
    source = _replace_exact(
        source,
        "   import flash.display.Sprite;\n",
        "   import flash.display.Sprite;\n"
        "   import system.Global;\n",
        "effects.Effects imports",
    )
    old_shake = (
        "      public static function shake(pTarget:DisplayObject, pDurationF:Number, pX:Number, pY:Number, pPowerX:Number, pPowerY:Number) : void\n"
        "      {\n"
        "         pTarget.x = pX;\n"
        "         pTarget.y = pX;\n"
        "         if(pPowerX != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDurationF,{\n"
        '               "useFrames":true,\n'
        '               "x":pPowerX,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "         if(pPowerY != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDurationF,{\n"
        '               "useFrames":true,\n'
        '               "y":pPowerY,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "      }"
    )
    new_shake = (
        "      public static function shake(pTarget:DisplayObject, pDurationF:Number, pX:Number, pY:Number, pPowerX:Number, pPowerY:Number) : void\n"
        "      {\n"
        "         var scale:Number = pTarget == Global.main ? Global.viewScale : 1;\n"
        "         var baseX:Number = pTarget == Global.main ? Global.viewportX + pX * scale : pX;\n"
        "         var baseY:Number = pTarget == Global.main ? Global.viewportY + pY * scale : pY;\n"
        "         pTarget.x = baseX;\n"
        "         pTarget.y = baseY;\n"
        "         if(pPowerX != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDurationF,{\n"
        '               "useFrames":true,\n'
        '               "x":baseX + pPowerX * scale,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "         if(pPowerY != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDurationF,{\n"
        '               "useFrames":true,\n'
        '               "y":baseY + pPowerY * scale,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_shake, new_shake, "effects.Effects.shake")


def _patch_scrolling_background(source: str) -> str:
    """Tile scrolling backgrounds cleanly across up to 2400px width and stretch static Bg3."""
    source = _replace_exact(
        source,
        "   import flash.events.Event;\n",
        "   import flash.events.Event;\n"
        "   import flash.utils.getDefinitionByName;\n"
        "   import flash.utils.getQualifiedClassName;\n",
        "Background imports",
    )
    old_body = (
        "      private var _graphic:MovieClip;\n"
        "      \n"
        "      public function Background(pGraphic:MovieClip, pScrollingCoef:Number)\n"
        "      {\n"
        "         super();\n"
        "         stop();\n"
        "         this._graphic = pGraphic;\n"
        "         this.addChild(pGraphic);\n"
        "         _scrollingCoef = pScrollingCoef;\n"
        "         this._update();\n"
        "         Global.stage.addEventListener(SequenceEvent.UPDATE_BACKGROUND,this._update);\n"
        "      }\n"
        "      \n"
        "      override protected function _manage(e:Event) : void\n"
        "      {\n"
        "         x -= ScrollingManager.speed * _scrollingCoef;\n"
        "         if(x < -width * 0.5)\n"
        "         {\n"
        "            x = 0;\n"
        "         }\n"
        "         if(x > 0)\n"
        "         {\n"
        "            x = -width * 0.5;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      override protected function _removeListeners(e:Event = null) : void\n"
        "      {\n"
        "         super._removeListeners(e);\n"
        "         Global.stage.removeEventListener(SequenceEvent.UPDATE_BACKGROUND,this._update);\n"
        "      }\n"
        "      \n"
        "      private function _update(e:Event = null) : void\n"
        "      {\n"
        "         x = 0;\n"
        "         this._graphic.gotoAndStop(SequenceManager.biom);\n"
        "      }"
    )
    new_body = (
        "      private var _graphic:MovieClip;\n"
        "      \n"
        "      private var _graphicClass:Class;\n"
        "      \n"
        "      private var _clones:Array;\n"
        "      \n"
        "      private var _graphicWidth:Number;\n"
        "      \n"
        "      private var _loopWidth:Number;\n"
        "      \n"
        "      public function Background(pGraphic:MovieClip, pScrollingCoef:Number)\n"
        "      {\n"
        "         super();\n"
        "         stop();\n"
        "         this._graphic = pGraphic;\n"
        "         this._graphicClass = getDefinitionByName(getQualifiedClassName(pGraphic)) as Class;\n"
        "         this._clones = [];\n"
        "         this._graphicWidth = 800;\n"
        "         this._loopWidth = 400;\n"
        "         this.addChild(pGraphic);\n"
        "         _scrollingCoef = pScrollingCoef;\n"
        "         this._update();\n"
        "         Global.stage.addEventListener(SequenceEvent.UPDATE_BACKGROUND,this._update);\n"
        "      }\n"
        "      \n"
        "      public function updateLayout() : void\n"
        "      {\n"
        "         var needed:int = 0;\n"
        "         var i:int = 0;\n"
        "         var clone:MovieClip = null;\n"
        "         if(_scrollingCoef == 0)\n"
        "         {\n"
        "            this._graphic.x = 0;\n"
        "            this._graphic.scaleX = Math.max(1,(Global.viewWidth + 160) / 800);\n"
        "            return;\n"
        "         }\n"
        "         this._graphic.scaleX = 1;\n"
        "         this._graphic.x = 0;\n"
        "         this._graphicWidth = this._graphic.width;\n"
        "         if(isNaN(this._graphicWidth) || this._graphicWidth < 100)\n"
        "         {\n"
        "            this._graphicWidth = 800;\n"
        "         }\n"
        "         this._loopWidth = this._graphicWidth * 0.5;\n"
        "         needed = Math.max(0,Math.ceil((Global.viewWidth + this._loopWidth + 64) / this._graphicWidth) - 1);\n"
        "         while(this._clones.length < needed && this._graphicClass != null)\n"
        "         {\n"
        "            clone = new this._graphicClass() as MovieClip;\n"
        "            clone.gotoAndStop(SequenceManager.biom);\n"
        "            this.addChild(clone);\n"
        "            this._clones.push(clone);\n"
        "         }\n"
        "         while(this._clones.length > needed)\n"
        "         {\n"
        "            clone = this._clones.pop() as MovieClip;\n"
        "            if(clone != null && this.contains(clone))\n"
        "            {\n"
        "               this.removeChild(clone);\n"
        "            }\n"
        "         }\n"
        "         for(i = 0; i < this._clones.length; i++)\n"
        "         {\n"
        "            clone = this._clones[i] as MovieClip;\n"
        "            clone.gotoAndStop(SequenceManager.biom);\n"
        "            clone.x = (i + 1) * this._graphicWidth;\n"
        "            clone.y = this._graphic.y;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      override protected function _manage(e:Event) : void\n"
        "      {\n"
        "         if(_scrollingCoef == 0)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         x -= ScrollingManager.speed * _scrollingCoef;\n"
        "         if(this._loopWidth > 1)\n"
        "         {\n"
        "            while(x <= -this._loopWidth)\n"
        "            {\n"
        "               x += this._loopWidth;\n"
        "            }\n"
        "            while(x > 0)\n"
        "            {\n"
        "               x -= this._loopWidth;\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      override protected function _removeListeners(e:Event = null) : void\n"
        "      {\n"
        "         super._removeListeners(e);\n"
        "         Global.stage.removeEventListener(SequenceEvent.UPDATE_BACKGROUND,this._update);\n"
        "      }\n"
        "      \n"
        "      private function _update(e:Event = null) : void\n"
        "      {\n"
        "         x = 0;\n"
        "         this._graphic.gotoAndStop(SequenceManager.biom);\n"
        "         this.updateLayout();\n"
        "      }"
    )
    return _replace_exact(source, old_body, new_body, "Background body")


def _patch_sequence(source: str) -> str:
    """Spawn sequences at Global.viewWidth and dispatch SEQUENCE_COMPLETE relative to viewWidth."""
    source = _replace_exact(
        source,
        "         x = 800;\n",
        "         x = Global.viewWidth;\n",
        "Sequence spawn x",
    )
    return _replace_exact(
        source,
        "         if(x < 800 - width)\n",
        "         if(x < Global.viewWidth - width)\n",
        "Sequence complete x",
    )


def _patch_sequence_manager(source: str) -> str:
    """Spawn bosses at Global.viewWidth + 900 and extend createLoot win delay on wide viewports."""
    source = _replace_exact(
        source,
        '         var boss:Enemy = new BossClass(Main.game.boss,1700,Physics.GROUND_Y - 6,"",0,false);',
        '         var boss:Enemy = new BossClass(Main.game.boss,Global.viewWidth + 900,Physics.GROUND_Y - 6,"",0,false);',
        "SequenceManager.createBoss spawn x",
    )
    return _replace_exact(
        source,
        "         var sequence:Sequence = new LOOT_ZONE[_zone]();\n"
        "         _delayWin.start();",
        "         var sequence:Sequence = new LOOT_ZONE[_zone]();\n"
        "         _delayWin.delayMin = 9 * 30 + Math.max(0,Math.ceil((Global.viewWidth - 800) / ScrollingManager.SPEED_START));\n"
        "         _delayWin.start();",
        "SequenceManager.createLoot delayMin",
    )


def _patch_arena(source: str) -> str:
    """Spawn Arena bosses at Global.viewWidth + 900."""
    source = _replace_exact(
        source,
        "   import utils.*;\n",
        "   import system.*;\n"
        "   import utils.*;\n",
        "Arena imports",
    )
    return _replace_exact(
        source,
        '         var boss:Enemy = new BossClass(Main.game.boss,1700,Physics.GROUND_Y - 6,"",0,false);',
        '         var boss:Enemy = new BossClass(Main.game.boss,Global.viewWidth + 900,Physics.GROUND_Y - 6,"",0,false);',
        "Arena._createBoss spawn x",
    )


def _patch_survival(source: str) -> str:
    """Spawn Survival zone/hardcore sequences at Global.viewWidth."""
    return _replace_exact(
        source,
        "         seq.x = 800;\n",
        "         seq.x = Global.viewWidth;\n",
        "Survival.update seq.x",
    )


def _patch_npc_generator(source: str) -> str:
    """Spawn Town background NPCs past Global.viewWidth."""
    source = _replace_exact(
        source,
        "   import utils.*;\n",
        "   import system.Global;\n"
        "   import utils.*;\n",
        "NpcGenerator imports",
    )
    return _replace_exact(
        source,
        "            npc.x = 900 + i * 30 + poseX;",
        "            npc.x = Global.viewWidth + 100 + i * 30 + poseX;",
        "NpcGenerator._create npc.x",
    )


def _patch_clouds_generator(source: str) -> str:
    """Spawn clouds past Global.viewWidth and spread initial clouds across viewport."""
    source = _replace_exact(
        source,
        "   import utils.*;\n",
        "   import system.Global;\n"
        "   import utils.*;\n",
        "CloudsGenerator imports",
    )
    source = _replace_exact(
        source,
        "         cloud.x = 800 + cloud.width;",
        "         cloud.x = Global.viewWidth + cloud.width;",
        "CloudsGenerator._create cloud.x",
    )
    old_first = (
        "      private static function _createFirstClouds() : void\n"
        "      {\n"
        "         var cloud:MovieClip = null;\n"
        "         for(var i:int = 0; i < 3; i++)\n"
        "         {\n"
        "            cloud = _create();\n"
        "            cloud.x = 100 + Maths.rand(600);\n"
        "         }\n"
        "      }"
    )
    new_first = (
        "      private static function _createFirstClouds() : void\n"
        "      {\n"
        "         var cloud:MovieClip = null;\n"
        "         var count:int = Math.max(3,Math.round(3 * Global.viewWidth / 800));\n"
        "         var spread:Number = Math.max(600,Global.viewWidth - 200);\n"
        "         for(var i:int = 0; i < count; i++)\n"
        "         {\n"
        "            cloud = _create();\n"
        "            cloud.x = 100 + Maths.rand(spread);\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_first, new_first, "CloudsGenerator._createFirstClouds")


def _patch_prisoner(source: str) -> str:
    """Anchor HelpAlert to right edge of Global.viewWidth and dismiss at viewWidth + 30."""
    source = _replace_exact(
        source,
        "   import utils.Service;\n",
        "   import system.Global;\n"
        "   import utils.Service;\n",
        "Prisoner imports",
    )
    old_block = (
        "         if(this._helpAlert.x == 0)\n"
        "         {\n"
        "            this._helpAlert.x = 800 - this._helpAlert.width * 0.5;\n"
        "            this._helpAlert.y = Service.y(this) - 74;\n"
        "         }\n"
        "         if(Main.game.effects.contains(this._helpAlert) && _x < 830)\n"
        "         {\n"
        "            Main.game.effects.removeChild(this._helpAlert);\n"
        "         }"
    )
    new_block = (
        "         if(this._helpAlert.x == 0)\n"
        "         {\n"
        "            this._helpAlert.y = Service.y(this) - 74;\n"
        "         }\n"
        "         if(Main.game.effects.contains(this._helpAlert))\n"
        "         {\n"
        "            this._helpAlert.x = Global.viewWidth - this._helpAlert.width * 0.5;\n"
        "         }\n"
        "         if(Main.game.effects.contains(this._helpAlert) && _x < Global.viewWidth + 30)\n"
        "         {\n"
        "            Main.game.effects.removeChild(this._helpAlert);\n"
        "         }"
    )
    return _replace_exact(source, old_block, new_block, "Prisoner._manage helpAlert")


def _patch_item(source: str) -> str:
    """Reparent collected items to HUD/uiRoot and widen magnet attraction range."""
    source = _replace_exact(
        source,
        "         Global.stage.addChild(this);",
        "         var hudHost:DisplayObjectContainer = Screens.hud.parent != null ? Screens.hud : Global.uiRoot;\n"
        "         if(hudHost == null)\n"
        "         {\n"
        "            hudHost = Global.stage;\n"
        "         }\n"
        "         hudHost.addChild(this);",
        "Item.getItem addChild",
    )
    source = _replace_exact(
        source,
        "         if(BonusManager.magnet.active && !this._attracted && !(this is ArmorItem) && _x <= 700)",
        "         if(BonusManager.magnet.active && !this._attracted && !(this is ArmorItem) && _x <= Global.viewWidth - 100)",
        "Item._manage magnet range",
    )
    return _replace_exact(
        source,
        "         else\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }",
        "         else if(parent != null)\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }",
        "Item._moveToHud removeChild guard",
    )


def _patch_gate(source: str) -> str:
    """Defer gate closing until within fair approach distance of Rogue."""
    source = _replace_exact(
        source,
        "   import utils.Maths;\n",
        "   import src.Main;\n"
        "   import utils.Maths;\n"
        "   import utils.Service;\n",
        "Gate imports",
    )
    old_block = (
        "         else\n"
        "         {\n"
        "            this._grid.y = Maths.increase(this._grid.y,0,0.85 + ScrollingManager.speed * 0.1);\n"
        "         }"
    )
    new_block = (
        "         else if(Service.x(this) <= Math.max(800,Main.game.rogue.x + 650))\n"
        "         {\n"
        "            this._grid.y = Maths.increase(this._grid.y,0,0.85 + ScrollingManager.speed * 0.1);\n"
        "         }"
    )
    return _replace_exact(source, old_block, new_block, "Gate._manage closing gate")


def _patch_block(source: str) -> str:
    """Use Service.x/y instead of summing parent.parent coordinates (avoids Global.main viewport offset)."""
    source = _replace_exact(
        source,
        "   import system.Global;\n",
        "   import system.Global;\n"
        "   import utils.Service;\n",
        "Block imports",
    )
    source = _replace_exact(
        source,
        "         var blockTop:Number = y + parent.y + parent.parent.y - height * 0.5;",
        "         var blockTop:Number = Service.y(this) - height * 0.5;",
        "Block._manageFloorCollision",
    )
    source = _replace_exact(
        source,
        "         var blockBottom:Number = y + parent.y + parent.parent.y + height * 0.5;",
        "         var blockBottom:Number = Service.y(this) + height * 0.5;",
        "Block._manageRoofCollision",
    )
    return _replace_exact(
        source,
        "         var blockX:Number = x + parent.x + parent.parent.x;\n"
        "         var blockY:Number = y + parent.y + parent.parent.y;",
        "         var blockX:Number = Service.x(this);\n"
        "         var blockY:Number = Service.y(this);",
        "Block._manageWallCollision",
    )


def _patch_rope(source: str) -> str:
    """Convert Rogue hang point via Global.main.localToGlobal before shape hitTestPoint."""
    source = _replace_exact(
        source,
        "   import flash.events.Event;\n",
        "   import flash.events.Event;\n"
        "   import flash.geom.Point;\n"
        "   import system.Global;\n",
        "Rope imports",
    )
    old_block = (
        "         var pointX:Number = rogue.x;\n"
        "         var pointY:Number = rogue.y - Rogue.HANG_POINT_Y;\n"
        "         var ropeEnd:Number = x + parent.x + width - 20;\n"
        "         if(!Keys.downHold && rogue.x < ropeEnd && rogue.canHang && this.hitTestPoint(pointX,pointY,true))"
    )
    new_block = (
        "         var hitPt:Point = Global.main.localToGlobal(new Point(rogue.x,rogue.y - Rogue.HANG_POINT_Y));\n"
        "         var ropeEnd:Number = x + parent.x + width - 20;\n"
        "         if(!Keys.downHold && rogue.x < ropeEnd && rogue.canHang && this.hitTestPoint(hitPt.x,hitPt.y,true))"
    )
    return _replace_exact(source, old_block, new_block, "Rope._manageCollision hitTestPoint")


def _patch_rogue(source: str) -> str:
    """Widescreen rope hitTestPoint + right clamps; trainer godMode, infiniteAmmo, infiniteStamina."""
    source = _replace_exact(
        source,
        "         if(this._stamina >= pCost)",
        "         if(Global.infiniteStamina || this._stamina >= pCost)",
        "Rogue._checkStamina",
    )
    source = _replace_exact(
        source,
        "         if(!_recoverDelay.running && !BonusManager.invincible.active)",
        "         if(!_recoverDelay.running && !BonusManager.invincible.active && !Global.godMode)",
        "Rogue._getHit godMode",
    )
    source = _replace_exact(
        source,
        "            this._stamina -= this._parachuteCost;",
        "            if(Global.infiniteStamina)\n"
        "            {\n"
        "               this._stamina = STAMINA_MAX;\n"
        "            }\n"
        "            else\n"
        "            {\n"
        "               this._stamina -= this._parachuteCost;\n"
        "            }",
        "Rogue._manageGravity infiniteStamina",
    )
    source = _replace_exact(
        source,
        "         if(x < 30 && _impactX < 0 || x > 760 && _impactX > 0)",
        "         if(x < 30 && _impactX < 0 || x > Global.viewWidth - 40 && _impactX > 0)",
        "Rogue._manageImpactX right clamp",
    )
    source = _replace_exact(
        source,
        "         if(!Rope.lastRope.hitTestPoint(x,y - HANG_POINT_Y,true))",
        "         var hitPt:Point = Global.main.localToGlobal(new Point(x,y - HANG_POINT_Y));\n"
        "         if(!Rope.lastRope.hitTestPoint(hitPt.x,hitPt.y,true))",
        "Rogue._manageHang hitTestPoint",
    )
    source = _replace_exact(
        source,
        "            if(Keys.rightHold && x < 730)",
        "            if(Keys.rightHold && x < Global.viewWidth - 70)",
        "Rogue._manageMove right clamp",
    )
    old_out = (
        "      private function _manageOutScreen(e:Event) : void\n"
        "      {\n"
        "         if(y > Physics.Y_DEATH && ShopItems.hasSprings && !this._hasUsedSprings)"
    )
    new_out = (
        "      private function _manageOutScreen(e:Event) : void\n"
        "      {\n"
        "         if(Global.godMode)\n"
        "         {\n"
        "            if(y > Physics.Y_DEATH)\n"
        "            {\n"
        "               y = 550;\n"
        "               if(x < 80)\n"
        "               {\n"
        "                  x = 150;\n"
        "               }\n"
        "               Sounds.boing.read(0.4);\n"
        "               this._jump(-Physics.Y_SPEED_MAX - 10);\n"
        "               this._hasPressParachute = false;\n"
        "            }\n"
        "            else if(x < Physics.X_DEATH)\n"
        "            {\n"
        "               x = 150;\n"
        "               _impactX = 0;\n"
        "               if(y > Physics.GROUND_Y)\n"
        "               {\n"
        "                  y = Physics.GROUND_Y - 20;\n"
        "               }\n"
        "               this._jump(-18);\n"
        "            }\n"
        "            return;\n"
        "         }\n"
        "         if(y > Physics.Y_DEATH && ShopItems.hasSprings && !this._hasUsedSprings)"
    )
    source = _replace_exact(source, old_out, new_out, "Rogue._manageOutScreen godMode rescue")
    source = _replace_exact(
        source,
        "            if(!BonusManager.infiniteProj.active)\n"
        "            {\n"
        "               --HudManager.nbProj;\n"
        "            }",
        "            if(!BonusManager.infiniteProj.active && !Global.infiniteAmmo)\n"
        "            {\n"
        "               --HudManager.nbProj;\n"
        "            }",
        "Rogue._manageProjectile infiniteAmmo",
    )
    source = _replace_exact(
        source,
        "      private function _manageStamina(e:Event) : void\n"
        "      {\n"
        "         this._stamina = Maths.increase(this._stamina,STAMINA_MAX,STAMINA_REGEN);\n"
        "      }",
        "      private function _manageStamina(e:Event) : void\n"
        "      {\n"
        "         if(Global.infiniteStamina)\n"
        "         {\n"
        "            this._stamina = STAMINA_MAX;\n"
        "            this._isTired = false;\n"
        "            return;\n"
        "         }\n"
        "         this._stamina = Maths.increase(this._stamina,STAMINA_MAX,STAMINA_REGEN);\n"
        "      }",
        "Rogue._manageStamina infiniteStamina",
    )
    source = _replace_exact(
        source,
        '         else if(moveIs("jumpBackFlip") && x < 730)',
        '         else if(moveIs("jumpBackFlip") && x < Global.viewWidth - 70)',
        "Rogue._manageSwing right clamp",
    )
    return _replace_exact(
        source,
        "         if(HudManager.nbProj > 0 || BonusManager.infiniteProj.active)",
        "         if(HudManager.nbProj > 0 || BonusManager.infiniteProj.active || Global.infiniteAmmo)",
        "Rogue._throw infiniteAmmo",
    )


def _patch_projectile(source: str) -> str:
    """Use Service.x/y and widen _isOut() right bound to Global.viewWidth + 200."""
    old_fn = (
        "      protected function _isOut() : Boolean\n"
        "      {\n"
        "         var _x:Number = x + parent.x + parent.parent.x;\n"
        "         var _y:Number = y + parent.y + parent.parent.y;\n"
        "         return _x > 1000 || _x < -200 || _y > 650 || !this._gravityEnabled && _y < -50;\n"
        "      }"
    )
    new_fn = (
        "      protected function _isOut() : Boolean\n"
        "      {\n"
        "         var _x:Number = Service.x(this);\n"
        "         var _y:Number = Service.y(this);\n"
        "         return _x > Global.viewWidth + 200 || _x < -200 || _y > 650 || !this._gravityEnabled && _y < -50;\n"
        "      }"
    )
    return _replace_exact(source, old_fn, new_fn, "Projectile._isOut")


def _patch_rogue_proj(source: str) -> str:
    """Widen RogueProj._isOut() right bound to Math.max(1750, Global.viewWidth + 950)."""
    return _replace_exact(
        source,
        "         return x > 1750;",
        "         return x > Math.max(1750,Global.viewWidth + 950);",
        "RogueProj._isOut",
    )


def _patch_enemy(source: str) -> str:
    """P6 + Widescreen: Restore die1 (a1/a4) and scale sight/far-kill/react bounds to viewWidth."""
    source = _replace_exact(
        source,
        "         this._sightPointX = 800 + width;",
        "         this._sightPointX = Global.viewWidth + width;",
        "Enemy._sightPointX",
    )
    source = _replace_exact(
        source,
        '            anime = rogue.moveIs("atk1") || rogue.moveIs("atk4") ? "die1" : "die2";',
        '            anime = rogue.moveIs("a1") || rogue.moveIs("a4") ? "die1" : "die2";',
        "src.characters.enemies.Enemy._chooseDeath",
    )
    source = _replace_exact(
        source,
        "            if(this._x > 810)",
        "            if(this._x > Global.viewWidth + 10)",
        "Enemy._die far kill",
    )
    return _replace_exact(
        source,
        "         if(this._x < 775 && Main.game.rogue.x < this._x)",
        "         if(this._x < Math.min(Global.viewWidth - 25,Math.max(775,Main.game.rogue.x + 650)) && Main.game.rogue.x < this._x)",
        "Enemy._reactWhenInSight",
    )


def _patch_boss(source: str) -> str:
    """Attach Boss life bar to Global.uiRoot centered at Global.viewWidth * 0.5."""
    old_bar = (
        "         Service.setClip(this._lifeBar,{\n"
        '            "x":400,\n'
        '            "y":50 + _nbBoss * 22\n'
        "         },Global.stage);"
    )
    new_bar = (
        "         Service.setClip(this._lifeBar,{\n"
        '            "x":Global.viewWidth * 0.5,\n'
        '            "y":50 + _nbBoss * 22\n'
        "         },Global.uiRoot != null ? Global.uiRoot : Global.stage);"
    )
    source = _replace_exact(source, old_bar, new_bar, "Boss._lifeBar attach")
    source = _replace_exact(
        source,
        "               Global.stage.removeChild(this._lifeBar);",
        "               if(this._lifeBar != null && this._lifeBar.parent != null)\n"
        "               {\n"
        "                  this._lifeBar.parent.removeChild(this._lifeBar);\n"
        "               }",
        "Boss._lifeBar remove",
    )
    return _replace_exact(
        source,
        "      protected function _manage(e:Event) : void\n"
        "      {\n"
        "      }",
        "      protected function _manage(e:Event) : void\n"
        "      {\n"
        "         if(this._lifeBar != null)\n"
        "         {\n"
        "            this._lifeBar.x = Global.viewWidth * 0.5;\n"
        "         }\n"
        "      }",
        "Boss._manage center lifeBar",
    )


def _patch_knight(source: str) -> str:
    """Adapt Knight boss jump/attack/wrap bounds to Global.viewWidth."""
    source = _replace_exact(
        source,
        "            startMove(Maths.abs(800 - x) * 1.21 / currentMove.totalFrames,-25);",
        "            startMove(Maths.abs(Global.viewWidth - x) * 1.21 / currentMove.totalFrames,-25);",
        "Knight._jumpBack",
    )
    source = _replace_exact(
        source,
        '         if(moveIs("wait") && (x < 760 || Maths.abs(x - Main.game.rogue.x) < 120))',
        '         if(moveIs("wait") && (x < Global.viewWidth - 40 || Maths.abs(x - Main.game.rogue.x) < 120))',
        "Knight._manage wait trigger",
    )
    source = _replace_exact(
        source,
        "            x = 1000 + (Arena.running && !Arena.inRush ? 2500 : 0);",
        "            x = Global.viewWidth + 200 + (Arena.running && !Arena.inRush ? 2500 : 0);",
        "Knight._manage slash wrap",
    )
    return _replace_exact(
        source,
        '         if(moveTypeIs("jump") && x > 770)\n'
        "         {\n"
        "            x = 770;\n"
        "         }",
        '         if(moveTypeIs("jump") && x > Global.viewWidth - 30)\n'
        "         {\n"
        "            x = Global.viewWidth - 30;\n"
        "         }",
        "Knight._manage jump clamp",
    )


def _patch_engineer(source: str) -> str:
    """Adapt Engineer boss hover/charge/special coordinates and charge range scaling."""
    source = _replace_exact(
        source,
        "         _sightPointX = 650;",
        "         _sightPointX = Global.viewWidth - 150;",
        "Engineer._sightPointX",
    )
    source = _replace_exact(
        source,
        "         startMove(45 * this._chargeDirection,0);\n"
        "         x = 400 + 500 * -this._chargeDirection;",
        "         var chargePower:Number = Math.max(45,(Global.viewWidth + 1252) / 54);\n"
        "         startMove(chargePower * this._chargeDirection,0);\n"
        "         x = this._chargeDirection > 0 ? -100 : Global.viewWidth + 100;",
        "Engineer._attackCharge",
    )
    source = _replace_exact(
        source,
        '            "x":400 + 350 * -this._chargeDirection,',
        '            "x":this._chargeDirection > 0 ? 50 : Global.viewWidth - 50,',
        "Engineer._displayAlert",
    )
    source = _replace_exact(
        source,
        "         _speedX = _x < 400 ? 15 : -15;",
        "         _speedX = _x < Global.viewWidth * 0.5 ? 15 : -15;",
        "Engineer._endCharge",
    )
    old_manage = (
        "      override protected function _manage(e:Event) : void\n"
        "      {\n"
        "         if(this._delayAttack.enabled)\n"
        "         {\n"
        "            x += _speedX;\n"
        "            if(this._goLeft)\n"
        "            {\n"
        "               _speedX = Maths.targetValue(_speedX,-this.SPEED_X_MAX,this.SPEED_X_PITCH);\n"
        "               if(_x < 350)\n"
        "               {\n"
        "                  this._goLeft = false;\n"
        "               }\n"
        "            }\n"
        "            else\n"
        "            {\n"
        "               _speedX = Maths.targetValue(_speedX,this.SPEED_X_MAX,this.SPEED_X_PITCH);\n"
        "               if(_x > 450)\n"
        "               {\n"
        "                  this._goLeft = true;\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "         else if(!_inSight)\n"
        "         {\n"
        "            x -= this.SPEED_X_MAX;\n"
        "         }\n"
        "         else if(this._simpleAttackAllowed && !_dead)\n"
        "         {\n"
        "            if(_x > 800 || _x < 0)"
    )
    new_manage = (
        "      override protected function _manage(e:Event) : void\n"
        "      {\n"
        "         super._manage(e);\n"
        "         var midX:Number = Global.viewWidth * 0.5;\n"
        "         if(this._delayAttack.enabled)\n"
        "         {\n"
        "            x += _speedX;\n"
        "            if(this._goLeft)\n"
        "            {\n"
        "               _speedX = Maths.targetValue(_speedX,-this.SPEED_X_MAX,this.SPEED_X_PITCH);\n"
        "               if(_x < midX - 50)\n"
        "               {\n"
        "                  this._goLeft = false;\n"
        "               }\n"
        "            }\n"
        "            else\n"
        "            {\n"
        "               _speedX = Maths.targetValue(_speedX,this.SPEED_X_MAX,this.SPEED_X_PITCH);\n"
        "               if(_x > midX + 50)\n"
        "               {\n"
        "                  this._goLeft = true;\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "         else if(!_inSight)\n"
        "         {\n"
        "            x -= this.SPEED_X_MAX;\n"
        "         }\n"
        "         else if(this._simpleAttackAllowed && !_dead)\n"
        "         {\n"
        "            if(_x > Global.viewWidth || _x < 0)"
    )
    source = _replace_exact(source, old_manage, new_manage, "Engineer._manage")
    source = _replace_exact(
        source,
        '               "x":400,',
        '               "x":Global.viewWidth * 0.5,',
        "Engineer._prepareSpecial",
    )
    return _replace_exact(
        source,
        "         var dynamite:Projectile = new Projectile(Dynamite,Main.game.projectiles,this,12,400,y - 25,-30 * i);",
        "         var dynamite:Projectile = new Projectile(Dynamite,Main.game.projectiles,this,12,Global.viewWidth * 0.5,y - 25,-30 * i);",
        "Engineer._throwSpecial",
    )


def _patch_wizard(source: str) -> str:
    """Adapt Wizard boss positions, teleport range, meteors, and wide beam scaling."""
    source = _replace_exact(
        source,
        "   import utils.*;\n",
        "   import system.*;\n"
        "   import utils.*;\n",
        "Wizard imports",
    )
    source = _replace_exact(
        source,
        "         for(var i:int = 0; i < 5; i++)\n"
        "         {\n"
        "            proj = new Projectile(FireballBig,Main.game.projectiles,this,40,750,560,-91 - i * 4.4 - this._nbAtkSpecial);",
        "         var spread:Number = 4.4 * Math.min(2.2,Math.max(1,Global.viewWidth / 800));\n"
        "         for(var i:int = 0; i < 5; i++)\n"
        "         {\n"
        "            proj = new Projectile(FireballBig,Main.game.projectiles,this,40,Global.viewWidth - 50,560,-91 - i * spread - this._nbAtkSpecial);",
        "Wizard._castMeteor",
    )
    source = _replace_exact(
        source,
        "            this._teleport(this.X_DEFAULT,560,this._attackBeam);",
        "            this._teleport(Global.viewWidth - 50,560,this._attackBeam);",
        "Wizard._nextPhase beam anchor",
    )
    source = _replace_exact(
        source,
        "         if(x > this.X_DEFAULT && _impactX > 0)\n"
        "         {\n"
        "            x = this.X_DEFAULT;\n"
        "            _impactX = 0;\n"
        "         }",
        "         if(x > Global.viewWidth - 50 && _impactX > 0)\n"
        "         {\n"
        "            x = Global.viewWidth - 50;\n"
        "            _impactX = 0;\n"
        "         }",
        "Wizard._manage right clamp",
    )
    old_beam_block = (
        '         if(Boolean(currentMove) && currentMove.currentLabel == "other")\n'
        "         {\n"
        '            if(moveIs("attackBeam"))\n'
        "            {\n"
        "               Effects.particle(FireParticle,1,Main.game.effects,660,520,10,20,2.5,false,false,0,-1,-1,0);\n"
        "            }"
    )
    new_beam_block = (
        '         if(moveIs("attackBeam") && Global.viewWidth > 1100 && Boolean(currentMove))\n'
        "         {\n"
        "            for(var bi:int = 0; bi < currentMove.numChildren; bi++)\n"
        "            {\n"
        "               var beamChild:DisplayObject = currentMove.getChildAt(bi);\n"
        "               if(beamChild.width > 300)\n"
        "               {\n"
        "                  beamChild.scaleX = Global.viewWidth / 1100;\n"
        "               }\n"
        "            }\n"
        "         }\n"
        '         if(Boolean(currentMove) && currentMove.currentLabel == "other")\n'
        "         {\n"
        '            if(moveIs("attackBeam"))\n'
        "            {\n"
        "               Effects.particle(FireParticle,1,Main.game.effects,x - 90,520,10,20,2.5,false,false,0,-1,-1,0);\n"
        "            }"
    )
    source = _replace_exact(source, old_beam_block, new_beam_block, "Wizard._manageAttack beam scaling")
    return _replace_exact(
        source,
        "         this._targetX = pX == -1 ? 150 + Maths.rand(500) : pX;",
        "         this._targetX = pX == -1 ? 150 + Maths.rand(Math.max(500,Global.viewWidth - 300)) : pX;",
        "Wizard._teleport range",
    )


def _patch_black_screen(source: str) -> str:
    """Attach BlackScreen to Global.uiRoot and size to full Global.viewWidth + 40."""
    source = _replace_exact(
        source,
        "   import flash.display.MovieClip;\n",
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.MovieClip;\n",
        "BlackScreen imports",
    )
    old_attach = (
        "         if(pDelayFrame == 0)\n"
        "         {\n"
        "            Global.stage.addChild(this);\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            TweenMax.delayedCall(pDelayFrame - 1,Global.stage.addChild,[this],true);\n"
        "         }"
    )
    new_attach = (
        "         x = -20;\n"
        "         y = -20;\n"
        "         width = Global.viewWidth + 40;\n"
        "         height = 640;\n"
        "         if(pDelayFrame == 0)\n"
        "         {\n"
        "            this._attachToHost();\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            TweenMax.delayedCall(pDelayFrame - 1,this._attachToHost,null,true);\n"
        "         }"
    )
    source = _replace_exact(source, old_attach, new_attach, "BlackScreen constructor")
    old_manage = (
        "      private function _manage(e:Event) : void\n"
        "      {\n"
        "         if(alpha == 0 || alpha == 1)\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }\n"
        "      }"
    )
    new_manage = (
        "      private function _attachToHost() : void\n"
        "      {\n"
        "         var host:DisplayObjectContainer = Global.uiRoot != null ? Global.uiRoot : Global.stage;\n"
        "         x = -20;\n"
        "         y = -20;\n"
        "         width = Global.viewWidth + 40;\n"
        "         height = 640;\n"
        "         if(!this._destroyed && host != null)\n"
        "         {\n"
        "            host.addChild(this);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _manage(e:Event) : void\n"
        "      {\n"
        "         x = -20;\n"
        "         width = Global.viewWidth + 40;\n"
        "         if(alpha == 0 || alpha == 1)\n"
        "         {\n"
        "            if(parent != null)\n"
        "            {\n"
        "               parent.removeChild(this);\n"
        "            }\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_manage, new_manage, "BlackScreen._manage")


def _patch_flash_screen(source: str) -> str:
    """Route Global.stage FlashScreen to Global.uiRoot and size to full Global.viewWidth + 40."""
    source = _replace_exact(
        source,
        "   import flash.events.Event;\n",
        "   import flash.events.Event;\n"
        "   import system.Global;\n",
        "FlashScreen imports",
    )
    source = _replace_exact(
        source,
        "         pContainer.addChild(this);",
        "         var host:DisplayObjectContainer = pContainer == Global.stage && Global.uiRoot != null ? Global.uiRoot : pContainer;\n"
        "         x = -20;\n"
        "         y = -20;\n"
        "         width = Global.viewWidth + 40;\n"
        "         height = 640;\n"
        "         host.addChild(this);",
        "FlashScreen constructor",
    )
    return _replace_exact(
        source,
        "         if(alpha > 0)\n"
        "         {\n"
        "            alpha -= this._decreaseValue;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }",
        "         x = -20;\n"
        "         width = Global.viewWidth + 40;\n"
        "         if(alpha > 0)\n"
        "         {\n"
        "            alpha -= this._decreaseValue;\n"
        "         }\n"
        "         else if(parent != null)\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }",
        "FlashScreen._manage",
    )


def _patch_light_particle(source: str) -> str:
    """Use logical viewport bounds (Global.viewWidth + 10, 610) instead of raw physical stage pixels."""
    source = _replace_exact(
        source,
        "            this._xMax = Global.stage.stageWidth + 10;",
        "            this._xMax = Global.viewWidth + 10;",
        "LightParticle _xMax",
    )
    return _replace_exact(
        source,
        "            this._yMax = Global.stage.stageHeight + 10;",
        "            this._yMax = 610;",
        "LightParticle _yMax",
    )


def _patch_hud_manager(source: str) -> str:
    """Pin right-side HUD elements to Global.viewWidth, center _distCnt, expose updateLayout(), and sync infiniteAmmo."""
    source = _replace_exact(
        source,
        "      private static var _distCnt:MovieClip = new DistanceCnt();",
        "      private static var _distCnt:MovieClip = new DistanceCnt();\n"
        "      \n"
        "      private static var _baseCaptured:Boolean = false;\n"
        "      \n"
        "      private static var _soulonIconBaseX:Number = 0;\n"
        "      \n"
        "      private static var _soulonsBaseX:Number = 0;\n"
        "      \n"
        "      private static var _distanceBaseX:Number = 0;\n"
        "      \n"
        "      private static var _challengeLifeBaseX:Number = 0;",
        "HudManager base fields",
    )
    old_ammo = (
        "         _hudLeft.flame.alpha = BonusManager.infiniteProj.active;\n"
        "         if(BonusManager.infiniteProj.active)\n"
        "         {\n"
        "            _hudLeft.frameProj.gotoAndStop(2);\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            _hudLeft.frameProj.gotoAndStop(1);\n"
        "         }"
    )
    new_ammo = (
        "         if(Global.infiniteAmmo && _nbProj < Upgrades.projMax)\n"
        "         {\n"
        "            nbProj = Upgrades.projMax;\n"
        "         }\n"
        "         var infAmmo:Boolean = BonusManager.infiniteProj.active || Global.infiniteAmmo;\n"
        "         _hudLeft.flame.alpha = Number(infAmmo);\n"
        "         if(infAmmo)\n"
        "         {\n"
        "            _hudLeft.frameProj.gotoAndStop(2);\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            _hudLeft.frameProj.gotoAndStop(1);\n"
        "         }"
    )
    source = _replace_exact(source, old_ammo, new_ammo, "HudManager._manage infiniteAmmo")
    source = _replace_exact(
        source,
        "      public static function shakeChallengeLife() : void\n"
        "      {\n"
        "         Effects.shake(_hudLeft.challengeLife,25,0,0,0,15);\n"
        "      }",
        "      public static function shakeChallengeLife() : void\n"
        "      {\n"
        "         var baseX:Number = _baseCaptured ? _challengeLifeBaseX + (Global.viewWidth - 800) : _hudLeft.challengeLife.x;\n"
        "         Effects.shake(_hudLeft.challengeLife,25,baseX,0,0,15);\n"
        "      }",
        "HudManager.shakeChallengeLife",
    )
    source = _replace_exact(
        source,
        "         _distCnt.x = 400;\n"
        "         _distCnt.y = 29;",
        "         _distCnt.y = 29;\n"
        "         updateLayout();",
        "HudManager.start layout",
    )
    old_stop = (
        "      public static function stop() : void\n"
        "      {\n"
        "         MemoryManager.stop();\n"
        "         Global.stage.removeEventListener(Event.ENTER_FRAME,_manage);\n"
        "      }"
    )
    new_stop = (
        "      public static function stop() : void\n"
        "      {\n"
        "         MemoryManager.stop();\n"
        "         Global.stage.removeEventListener(Event.ENTER_FRAME,_manage);\n"
        "      }\n"
        "      \n"
        "      public static function updateLayout() : void\n"
        "      {\n"
        "         if(!_baseCaptured)\n"
        "         {\n"
        "            _soulonIconBaseX = _hudLeft.soulonIcon.x;\n"
        "            _soulonsBaseX = _hudLeft.soulons.x;\n"
        "            _distanceBaseX = _hudLeft.distance.x;\n"
        "            _challengeLifeBaseX = _hudLeft.challengeLife.x;\n"
        "            _baseCaptured = true;\n"
        "         }\n"
        "         var delta:Number = Global.viewWidth - 800;\n"
        "         _hudLeft.soulonIcon.x = _soulonIconBaseX + delta;\n"
        "         _hudLeft.soulons.x = _soulonsBaseX + delta;\n"
        "         _hudLeft.distance.x = _distanceBaseX + delta;\n"
        "         _hudLeft.challengeLife.x = _challengeLifeBaseX + delta;\n"
        "         _distCnt.x = Global.viewWidth * 0.5;\n"
        "         if(TextFields.fpsCnt != null)\n"
        "         {\n"
        "            TextFields.fpsCnt.x = Global.viewWidth - 50;\n"
        "         }\n"
        "         if(TextFields.memCnt != null)\n"
        "         {\n"
        "            TextFields.memCnt.x = Global.viewWidth - 150;\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_stop, new_stop, "HudManager.updateLayout")


def _patch_soulons_manager(source: str) -> str:
    """Center combo banner and bar at Global.viewWidth * 0.5 and expose updateLayout()."""
    source = _replace_exact(
        source,
        '            comboBox = new InfoBox("Combo x" + (_combo + 1) + " !",HudManager.comboBoxes,400,80,_comboDelay.delayMin,size,Texts.comboBox,TextFields.filterBrownLarge);',
        '            comboBox = new InfoBox("Combo x" + (_combo + 1) + " !",HudManager.comboBoxes,Global.viewWidth * 0.5,80,_comboDelay.delayMin,size,Texts.comboBox,TextFields.filterBrownLarge);',
        "SoulonsManager comboBox x",
    )
    source = _replace_exact(
        source,
        "            Service.setClip(_comboBar,{\n"
        '               "x":400,\n'
        '               "y":118\n'
        "            },HudManager.comboBoxes);",
        "            Service.setClip(_comboBar,{\n"
        '               "x":Global.viewWidth * 0.5,\n'
        '               "y":118\n'
        "            },HudManager.comboBoxes);",
        "SoulonsManager _comboBar x",
    )
    old_update = (
        "      public static function updateTotal() : void\n"
        "      {\n"
        "         _total += gameTotalUpgraded;\n"
        "      }"
    )
    new_update = (
        "      public static function updateLayout() : void\n"
        "      {\n"
        "         var cx:Number = Global.viewWidth * 0.5;\n"
        "         if(_comboBar != null)\n"
        "         {\n"
        "            _comboBar.x = cx;\n"
        "         }\n"
        "         if(HudManager.comboBoxes != null)\n"
        "         {\n"
        "            for(var i:int = 0; i < HudManager.comboBoxes.numChildren; i++)\n"
        "            {\n"
        "               HudManager.comboBoxes.getChildAt(i).x = cx;\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public static function updateTotal() : void\n"
        "      {\n"
        "         _total += gameTotalUpgraded;\n"
        "      }"
    )
    return _replace_exact(source, old_update, new_update, "SoulonsManager.updateLayout")


def _patch_bonus_manager(source: str) -> str:
    """Center power-up info boxes at Global.viewWidth * 0.5 and expose trigger(pIndex)."""
    old_add = (
        "      public static function add() : void\n"
        "      {\n"
        "         var rogue:Rogue = Main.game.rogue;\n"
        "         var i:int = Maths.randInt(_bonus.length);\n"
        "         var bonus:Bonus = _bonus[i] as Bonus;\n"
        "         var box:InfoBox = new InfoBox(bonus.title,HudManager.infoBoxes,400,180,50,60,Texts.infoBox,TextFields.filterBrownLarge);\n"
        "         Sounds.notification.read(0.5);\n"
        "         bonus.start(DURATIONS[i] + ShopItems.bonus);\n"
        "      }"
    )
    new_add = (
        "      public static function add() : void\n"
        "      {\n"
        "         var i:int = Maths.randInt(_bonus.length);\n"
        "         trigger(i);\n"
        "      }\n"
        "      \n"
        "      public static function trigger(pIndex:int) : void\n"
        "      {\n"
        "         if(pIndex < 0 || pIndex >= _bonus.length)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var bonus:Bonus = _bonus[pIndex] as Bonus;\n"
        "         if(bonus == null)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var box:InfoBox = new InfoBox(bonus.title,HudManager.infoBoxes,Global.viewWidth * 0.5,180,50,60,Texts.infoBox,TextFields.filterBrownLarge);\n"
        "         Sounds.notification.read(0.5);\n"
        "         bonus.start(DURATIONS[pIndex] + ShopItems.bonus);\n"
        "      }"
    )
    return _replace_exact(source, old_add, new_add, "BonusManager.add/trigger")


def _patch_scrolling_manager(source: str) -> str:
    """Apply Global.scrollTempo multiplier to non-traveling scroll speed."""
    return _replace_exact(
        source,
        "      public static function get speed() : Number\n"
        "      {\n"
        "         return _speed + _boostValue;\n"
        "      }",
        "      public static function get speed() : Number\n"
        "      {\n"
        "         return _traveling ? _speed : (_speed + _boostValue) * Global.scrollTempo;\n"
        "      }",
        "ScrollingManager.speed",
    )


def _patch_screen(source: str) -> str:
    """Route root screens to Global.uiRoot, center non-fullViewport screens, expand full-bleed backgrounds, and size mask."""
    source = _replace_exact(
        source,
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.events.Event;\n",
        "   import flash.display.DisplayObject;\n"
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.GradientType;\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.display.Shape;\n"
        "   import flash.display.SimpleButton;\n"
        "   import flash.display.Sprite;\n"
        "   import flash.events.Event;\n"
        "   import flash.geom.Matrix;\n"
        "   import flash.geom.Rectangle;\n"
        "   import flash.utils.Dictionary;\n"
        "   import flash.utils.getQualifiedClassName;\n",
        "Screen imports",
    )
    source = _replace_exact(
        source,
        "      private var _function:Function;",
        "      private var _function:Function;\n"
        "      \n"
        "      public var fullViewport:Boolean = false;\n"
        "      \n"
        "      public var clipTo800:Boolean = false;\n"
        "      \n"
        "      public var expandBackground:Boolean = false;\n"
        "      \n"
        "      private var _isRoot:Boolean = false;\n"
        "      \n"
        "      private var _baseX:Number = 0;\n"
        "      \n"
        "      private var _baseY:Number = 0;\n"
        "      \n"
        "      private var _bgMetrics:Dictionary = new Dictionary(true);\n"
        "      \n"
        "      private var _lastBgFrame:int = -1;\n"
        "      \n"
        "      private var _lastBgWidth:Number = -1;\n"
        "      \n"
        "      private var _lastBgWide:Boolean = false;",
        "Screen layout fields",
    )
    old_hide = (
        "      public function hide(e:Event = null) : void\n"
        "      {\n"
        "         if(this._visible)\n"
        "         {\n"
        "            this._container.removeChild(this);\n"
        "            if(this._function != null)\n"
        "            {\n"
        "               this._function();\n"
        "            }\n"
        "            if(this._hasMask)\n"
        "            {\n"
        "               this._container.removeChild(this._screensMask);\n"
        "            }\n"
        "         }\n"
        "         this.dispatchEvent(new Event(InterfaceEvent.SCREEN_HIDE));\n"
        "      }"
    )
    new_hide = (
        "      public function hide(e:Event = null) : void\n"
        "      {\n"
        "         this.removeEventListener(Event.ENTER_FRAME,this._onExpandFrame);\n"
        "         if(this._visible)\n"
        "         {\n"
        "            if(this._container != null && this._container.contains(this))\n"
        "            {\n"
        "               this._container.removeChild(this);\n"
        "            }\n"
        "            if(this._function != null)\n"
        "            {\n"
        "               this._function();\n"
        "            }\n"
        "            if(this._hasMask && this._container != null && this._container.contains(this._screensMask))\n"
        "            {\n"
        "               this._container.removeChild(this._screensMask);\n"
        "            }\n"
        "         }\n"
        "         this.dispatchEvent(new Event(InterfaceEvent.SCREEN_HIDE));\n"
        "      }"
    )
    source = _replace_exact(source, old_hide, new_hide, "Screen.hide")

    old_remove = (
        "      private function _remove(e:Event) : void\n"
        "      {\n"
        "         this._visible = false;\n"
        "      }"
    )
    new_remove = (
        "      private function _remove(e:Event) : void\n"
        "      {\n"
        "         this._visible = false;\n"
        "         this.removeEventListener(Event.ENTER_FRAME,this._onExpandFrame);\n"
        "      }"
    )
    source = _replace_exact(source, old_remove, new_remove, "Screen._remove")

    old_show = (
        "      public function show(pContainer:DisplayObjectContainer = null, pX:Number = 0, pY:Number = 0, pHasMask:Boolean = false, pMaskAlpha:Number = 0.5) : void\n"
        "      {\n"
        "         alpha = 1;\n"
        "         x = pX;\n"
        "         y = pY;\n"
        "         scaleX = 1;\n"
        "         scaleY = 1;\n"
        "         this._hasMask = pHasMask;\n"
        "         this._container = pContainer;\n"
        "         if(this._container == null)\n"
        "         {\n"
        "            this._container = Global.stage;\n"
        "         }\n"
        "         if(this._hasMask)\n"
        "         {\n"
        "            this._container.addChild(this._screensMask);\n"
        "            this._screensMask.alpha = pMaskAlpha;\n"
        "            this._screensMask.gotoAndPlay(2);\n"
        "         }\n"
        "         this._container.addChild(this);\n"
        "         this._visible = true;\n"
        "      }"
    )
    new_show = (
        "      public static function expandContainerBackgrounds(container:DisplayObjectContainer, metrics:Dictionary, recurseOneLevel:Boolean = false) : void\n"
        "      {\n"
        "         if(container == null || metrics == null)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var cls:String = getQualifiedClassName(container);\n"
        "         var expand:Boolean = Global.widescreen && Global.viewWidth > 800;\n"
        "         var targetLeft:Number = cls == \"logos::SoulGame2014\" ? -Global.viewWidth * 0.5 - 40 : -Global.centerOffsetX - 40;\n"
        "         var targetWidth:Number = Global.viewWidth + 80;\n"
        "         if(cls == \"ScreenTitle\")\n"
        "         {\n"
        "            _expandTitleScreen(container,targetLeft,targetWidth,expand);\n"
        "            return;\n"
        "         }\n"
        "         if(cls == \"ScreenMap\")\n"
        "         {\n"
        "            _expandMapScreen(container,metrics,targetLeft,targetWidth,expand);\n"
        "            return;\n"
        "         }\n"
        "         if(cls == \"ScreenSkins\")\n"
        "         {\n"
        "            _hideSkinsOffstage(container,expand);\n"
        "         }\n"
        "         if(cls == \"ScreenArenaComplete\" && container is MovieClip && MovieClip(container).currentFrame < 20)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         _expandSpan(container,metrics,targetLeft,targetWidth,recurseOneLevel,true);\n"
        "      }\n"
        "      \n"
        "      private static function _expandTitleScreen(container:DisplayObjectContainer, targetLeft:Number, targetWidth:Number, expand:Boolean) : void\n"
        "      {\n"
        "         var sp:Sprite = null;\n"
        "         var anime:DisplayObjectContainer = null;\n"
        "         var i:int = 0;\n"
        "         var child:DisplayObject = null;\n"
        "         var csp:Sprite = null;\n"
        "         var cb:Rectangle = null;\n"
        "         var gm:Matrix = null;\n"
        "         if(container is Sprite)\n"
        "         {\n"
        "            sp = Sprite(container);\n"
        "            sp.graphics.clear();\n"
        "            if(expand)\n"
        "            {\n"
        "               sp.graphics.beginFill(986117,1);\n"
        "               sp.graphics.drawRect(targetLeft,-40,targetWidth,680);\n"
        "               sp.graphics.endFill();\n"
        "            }\n"
        "         }\n"
        "         anime = container.getChildByName(\"anime\") as DisplayObjectContainer;\n"
        "         if(anime == null)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         for(i = 0; i < anime.numChildren; i++)\n"
        "         {\n"
        "            child = anime.getChildAt(i);\n"
        "            if(child is Sprite)\n"
        "            {\n"
        "               csp = Sprite(child);\n"
        "               if(csp.numChildren == 2 && csp.getChildAt(0) is Shape)\n"
        "               {\n"
        "                  cb = csp.getChildAt(0).getBounds(csp);\n"
        "                  if(cb.left < -480 && cb.right > 530)\n"
        "                  {\n"
        "                     csp.graphics.clear();\n"
        "                     if(expand)\n"
        "                     {\n"
        "                        csp.graphics.beginFill(986117,1);\n"
        "                        csp.graphics.drawRect(-3000,-1500,2502,3000);\n"
        "                        csp.graphics.drawRect(548,-1500,2452,3000);\n"
        "                        csp.graphics.drawRect(-3000,-1500,6000,1084);\n"
        "                        csp.graphics.drawRect(-3000,398,6000,1102);\n"
        "                        csp.graphics.endFill();\n"
        "                     }\n"
        "                  }\n"
        "               }\n"
        "               else if(i == 0 && csp.numChildren == 1 && csp.getChildAt(0) is Shape)\n"
        "               {\n"
        "                  cb = csp.getChildAt(0).getBounds(csp);\n"
        "                  if(cb.right > 580 && cb.height < 740)\n"
        "                  {\n"
        "                     csp.graphics.clear();\n"
        "                     if(expand)\n"
        "                     {\n"
        "                        csp.graphics.beginFill(1970951,1);\n"
        "                        csp.graphics.drawRect(-2600,-1200,5200,1216);\n"
        "                        csp.graphics.endFill();\n"
        "                        gm = new Matrix();\n"
        "                        gm.createGradientBox(5200,260,Math.PI * 0.5,-2600,16);\n"
        "                        csp.graphics.beginGradientFill(GradientType.LINEAR,[986123,3874319,4859411],[1,1,1],[0,140,255],gm);\n"
        "                        csp.graphics.drawRect(-2600,16,5200,1184);\n"
        "                        csp.graphics.endFill();\n"
        "                     }\n"
        "                  }\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _expandMapScreen(container:DisplayObjectContainer, metrics:Dictionary, targetLeft:Number, targetWidth:Number, expand:Boolean) : void\n"
        "      {\n"
        "         var sp:Sprite = null;\n"
        "         var i:int = 0;\n"
        "         var child:DisplayObject = null;\n"
        "         var cCls:String = null;\n"
        "         var sub:DisplayObjectContainer = null;\n"
        "         var la:Number = NaN;\n"
        "         var lb:Number = NaN;\n"
        "         if(container is Sprite)\n"
        "         {\n"
        "            sp = Sprite(container);\n"
        "            sp.graphics.clear();\n"
        "            if(expand)\n"
        "            {\n"
        "               sp.graphics.beginFill(919556,1);\n"
        "               sp.graphics.drawRect(targetLeft,-40,targetWidth,680);\n"
        "               sp.graphics.endFill();\n"
        "            }\n"
        "         }\n"
        "         for(i = 0; i < container.numChildren; i++)\n"
        "         {\n"
        "            child = container.getChildAt(i);\n"
        "            if(child.name == \"road\")\n"
        "            {\n"
        "               child.scrollRect = expand ? new Rectangle(-260,-220,560,500) : null;\n"
        "               continue;\n"
        "            }\n"
        "            cCls = getQualifiedClassName(child);\n"
        "            if(cCls == \"mapEffecs\" && child is DisplayObjectContainer)\n"
        "            {\n"
        "               sub = DisplayObjectContainer(child);\n"
        "               if(Math.abs(sub.scaleX) > 0.001)\n"
        "               {\n"
        "                  la = (targetLeft - sub.x) / sub.scaleX;\n"
        "                  lb = (targetLeft + targetWidth - sub.x) / sub.scaleX;\n"
        "                  _expandSpan(sub,metrics,Math.min(la,lb),Math.abs(lb - la),false,true);\n"
        "               }\n"
        "               continue;\n"
        "            }\n"
        "            if(child is Shape)\n"
        "            {\n"
        "               _applyChildSpan(child,container,metrics,targetLeft,targetWidth,expand,false);\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _hideSkinsOffstage(container:DisplayObjectContainer, expand:Boolean) : void\n"
        "      {\n"
        "         var t2:DisplayObject = container.getChildByName(\"tooltipTier2\");\n"
        "         var t3:DisplayObject = container.getChildByName(\"tooltipTier3\");\n"
        "         if(t2 != null)\n"
        "         {\n"
        "            t2.visible = !expand;\n"
        "         }\n"
        "         if(t3 != null)\n"
        "         {\n"
        "            t3.visible = !expand;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _isSkippedBackgroundChild(child:DisplayObject) : Boolean\n"
        "      {\n"
        "         if(child == null || child is ButtonCore || child is SimpleButton || child is TextField)\n"
        "         {\n"
        "            return true;\n"
        "         }\n"
        "         var nm:String = child.name;\n"
        "         if(nm == \"bar\" || nm == \"waitForApi\" || nm == \"road\" || nm == \"trophies\" || nm == \"result\" || nm == \"overallBar\" || nm == \"slots\" || nm == \"missions\" || nm == \"badges\" || nm == \"prisoners\" || nm == \"starsChallenge\" || nm == \"trophyScore\" || nm == \"trophyDistance\" || nm == \"tooltipTier2\" || nm == \"tooltipTier3\" || nm == \"anime\" || nm == \"letters\" || nm == \"head\" || nm == \"studio\")\n"
        "         {\n"
        "            return true;\n"
        "         }\n"
        "         var cCls:String = getQualifiedClassName(child);\n"
        "         if(cCls == \"RogueSoul2_fla::mainFrame_4\" || cCls == \"flash.display::MorphShape\" || cCls == \"mapEffecs\" || cCls == \"notDopplerLogoLink\")\n"
        "         {\n"
        "            return true;\n"
        "         }\n"
        "         return false;\n"
        "      }\n"
        "      \n"
        "      private static function _expandSpan(container:DisplayObjectContainer, metrics:Dictionary, targetLeft:Number, targetWidth:Number, recurseOneLevel:Boolean, allowFullScreen:Boolean) : void\n"
        "      {\n"
        "         var i:int = 0;\n"
        "         var child:DisplayObject = null;\n"
        "         var sub:DisplayObjectContainer = null;\n"
        "         var inner:DisplayObject = null;\n"
        "         var la:Number = NaN;\n"
        "         var lb:Number = NaN;\n"
        "         var subLeft:Number = NaN;\n"
        "         var subWidth:Number = NaN;\n"
        "         var expand:Boolean = Global.widescreen && Global.viewWidth > 800;\n"
        "         for(i = 0; i < container.numChildren; i++)\n"
        "         {\n"
        "            child = container.getChildAt(i);\n"
        "            if(_isSkippedBackgroundChild(child))\n"
        "            {\n"
        "               continue;\n"
        "            }\n"
        "            if(child is Shape)\n"
        "            {\n"
        "               _applyChildSpan(child,container,metrics,targetLeft,targetWidth,expand,allowFullScreen);\n"
        "            }\n"
        "            else if(child is DisplayObjectContainer)\n"
        "            {\n"
        "               sub = DisplayObjectContainer(child);\n"
        "               if(Math.abs(sub.scaleX) <= 0.001)\n"
        "               {\n"
        "                  continue;\n"
        "               }\n"
        "               la = (targetLeft - sub.x) / sub.scaleX;\n"
        "               lb = (targetLeft + targetWidth - sub.x) / sub.scaleX;\n"
        "               subLeft = Math.min(la,lb);\n"
        "               subWidth = Math.abs(lb - la);\n"
        "               if(sub.numChildren == 1 && sub.getChildAt(0) is Shape)\n"
        "               {\n"
        "                  inner = sub.getChildAt(0);\n"
        "                  _applyWrappedChildSpan(inner,sub,metrics,subLeft,subWidth,expand,allowFullScreen);\n"
        "               }\n"
        "               else if(recurseOneLevel)\n"
        "               {\n"
        "                  _expandSpan(sub,metrics,subLeft,subWidth,false,allowFullScreen);\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _applyWrappedChildSpan(inner:DisplayObject, wrapper:DisplayObjectContainer, metrics:Dictionary, targetLeft:Number, targetWidth:Number, expand:Boolean, allowFullScreen:Boolean) : void\n"
        "      {\n"
        "         var saved:Object = metrics[inner];\n"
        "         var b:Rectangle = null;\n"
        "         var effW:Number = NaN;\n"
        "         var effH:Number = NaN;\n"
        "         var ratio:Number = NaN;\n"
        "         if(saved == null)\n"
        "         {\n"
        "            b = inner.getBounds(wrapper);\n"
        "            saved = {\n"
        '               "x":inner.x,\n'
        '               "scaleX":inner.scaleX,\n'
        '               "bLeft":b.left,\n'
        '               "bWidth":b.width,\n'
        '               "bHeight":b.height\n'
        "            };\n"
        "            metrics[inner] = saved;\n"
        "         }\n"
        "         effW = saved.bWidth * Math.abs(wrapper.scaleX);\n"
        "         effH = saved.bHeight * Math.abs(wrapper.scaleY);\n"
        "         if(saved.bWidth <= 0 || effW < 780)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         if(!((allowFullScreen && effH >= 520) || effH <= 115))\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         if(expand)\n"
        "         {\n"
        "            ratio = targetWidth / saved.bWidth;\n"
        "            inner.scaleX = saved.scaleX * ratio;\n"
        "            inner.x = targetLeft + (saved.x - saved.bLeft) * ratio;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            inner.scaleX = saved.scaleX;\n"
        "            inner.x = saved.x;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _applyChildSpan(child:DisplayObject, container:DisplayObjectContainer, metrics:Dictionary, targetLeft:Number, targetWidth:Number, expand:Boolean, allowFullScreen:Boolean) : void\n"
        "      {\n"
        "         var saved:Object = metrics[child];\n"
        "         var b:Rectangle = null;\n"
        "         var ratio:Number = NaN;\n"
        "         if(saved == null)\n"
        "         {\n"
        "            b = child.getBounds(container);\n"
        "            saved = {\n"
        '               "x":child.x,\n'
        '               "scaleX":child.scaleX,\n'
        '               "bLeft":b.left,\n'
        '               "bWidth":b.width,\n'
        '               "bHeight":b.height\n'
        "            };\n"
        "            metrics[child] = saved;\n"
        "         }\n"
        "         if(saved.bWidth < 780)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         if(!((allowFullScreen && saved.bHeight >= 520) || saved.bHeight <= 115))\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         if(expand)\n"
        "         {\n"
        "            ratio = targetWidth / saved.bWidth;\n"
        "            child.scaleX = saved.scaleX * ratio;\n"
        "            child.x = targetLeft + (saved.x - saved.bLeft) * ratio;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            child.scaleX = saved.scaleX;\n"
        "            child.x = saved.x;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _onExpandFrame(e:Event) : void\n"
        "      {\n"
        "         if(!this._visible || !this.expandBackground)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var trackedFrame:int = this.currentFrame;\n"
        "         if(this.anime != null)\n"
        "         {\n"
        "            trackedFrame = this.anime.currentFrame;\n"
        "         }\n"
        "         if(trackedFrame == this._lastBgFrame && Global.viewWidth == this._lastBgWidth && Global.widescreen == this._lastBgWide)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         this._lastBgFrame = trackedFrame;\n"
        "         this._lastBgWidth = Global.viewWidth;\n"
        "         this._lastBgWide = Global.widescreen;\n"
        "         expandContainerBackgrounds(this,this._bgMetrics,this.anime != null);\n"
        "      }\n"
        "      \n"
        "      public function show(pContainer:DisplayObjectContainer = null, pX:Number = 0, pY:Number = 0, pHasMask:Boolean = false, pMaskAlpha:Number = 0.5) : void\n"
        "      {\n"
        "         alpha = 1;\n"
        "         this._baseX = pX;\n"
        "         this._baseY = pY;\n"
        "         scaleX = 1;\n"
        "         scaleY = 1;\n"
        "         this._hasMask = pHasMask;\n"
        "         this._isRoot = pContainer == null || pContainer == Global.stage || pContainer == Global.uiRoot;\n"
        "         if(this._isRoot)\n"
        "         {\n"
        "            this._container = Global.uiRoot != null ? Global.uiRoot : Global.stage;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            this._container = pContainer;\n"
        "         }\n"
        "         if(this._hasMask)\n"
        "         {\n"
        "            this._container.addChild(this._screensMask);\n"
        "            this._screensMask.alpha = pMaskAlpha;\n"
        "            this._screensMask.gotoAndPlay(2);\n"
        "         }\n"
        "         this._container.addChild(this);\n"
        "         this._visible = true;\n"
        "         this._lastBgFrame = -1;\n"
        "         this.updateViewportLayout();\n"
        "         if(this.expandBackground && (this.totalFrames > 1 || this.anime != null))\n"
        "         {\n"
        "            this.addEventListener(Event.ENTER_FRAME,this._onExpandFrame,false,0,true);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public function updateViewportLayout() : void\n"
        "      {\n"
        "         if(this._isRoot)\n"
        "         {\n"
        "            x = this.fullViewport ? this._baseX : this._baseX + Global.centerOffsetX;\n"
        "            y = this._baseY;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            x = this._baseX;\n"
        "            y = this._baseY;\n"
        "         }\n"
        "         if(this.clipTo800)\n"
        "         {\n"
        "            scrollRect = Global.viewWidth > 800 ? new Rectangle(0,0,800,600) : null;\n"
        "         }\n"
        "         if(this.expandBackground)\n"
        "         {\n"
        "            this._lastBgWidth = Global.viewWidth;\n"
        "            this._lastBgWide = Global.widescreen;\n"
        "            this._lastBgFrame = this.anime != null ? this.anime.currentFrame : this.currentFrame;\n"
        "            expandContainerBackgrounds(this,this._bgMetrics,this.anime != null);\n"
        "         }\n"
        "         if(this._screensMask != null)\n"
        "         {\n"
        "            this._screensMask.x = -20;\n"
        "            this._screensMask.y = -20;\n"
        "            this._screensMask.width = Global.viewWidth + 40;\n"
        "            this._screensMask.height = 640;\n"
        "         }\n"
        "      }"
    )
    source = _replace_exact(source, old_show, new_show, "Screen.show/updateViewportLayout")

    old_slide = (
        "      public function slide(pFromX:Number, pFromY:Number, pDelayCome:Number = 0, pDelayLeave:Number = 0, pDurationS:* = 0.6, pWaitForMask:Boolean = true) : void\n"
        "      {\n"
        "         TweenMax.from(this,pDurationS,{\n"
        '            "x":pFromX,\n'
        '            "y":pFromY,\n'
        '            "ease":Strong.easeOut,\n'
        '            "delay":pDelayCome,\n'
        '            "overwrite":5\n'
        "         });\n"
        "         if(pDelayLeave > 0)\n"
        "         {\n"
        "            TweenMax.to(this,0.8,{\n"
        '               "x":pFromX,\n'
        '               "y":pFromY,\n'
        '               "ease":Strong.easeIn,\n'
        '               "delay":pDelayLeave,\n'
        '               "onComplete":this.hide,\n'
        '               "overwrite":5\n'
        "            });\n"
        "         }"
    )
    new_slide = (
        "      public function slide(pFromX:Number, pFromY:Number, pDelayCome:Number = 0, pDelayLeave:Number = 0, pDurationS:* = 0.6, pWaitForMask:Boolean = true) : void\n"
        "      {\n"
        "         var fromX:Number = this._isRoot && !this.fullViewport ? pFromX + Global.centerOffsetX : pFromX;\n"
        "         TweenMax.from(this,pDurationS,{\n"
        '            "x":fromX,\n'
        '            "y":pFromY,\n'
        '            "ease":Strong.easeOut,\n'
        '            "delay":pDelayCome,\n'
        '            "overwrite":5\n'
        "         });\n"
        "         if(pDelayLeave > 0)\n"
        "         {\n"
        "            TweenMax.to(this,0.8,{\n"
        '               "x":fromX,\n'
        '               "y":pFromY,\n'
        '               "ease":Strong.easeIn,\n'
        '               "delay":pDelayLeave,\n'
        '               "onComplete":this.hide,\n'
        '               "overwrite":5\n'
        "            });\n"
        "         }"
    )
    return _replace_exact(source, old_slide, new_slide, "Screen.slide")


def _patch_menu(source: str) -> str:
    """P4 + Widescreen + Trainer + Ad-strip: Fix _checkSurvival, hide RS1/FreeSoulons promos, clamp confirmBuySkin, host CreditSecret/mask in uiRoot, refreshInfo()."""
    source = _replace_exact(
        source,
        "   import flash.filters.*;\n",
        "   import flash.filters.*;\n"
        "   import flash.geom.Rectangle;\n",
        "Menu imports",
    )
    source = _replace_exact(
        source,
        '      _button = new ButtonMax(ButtonRogueSoul1,Screens.titleButtons2,"",490,465,_clickRogueSoul1);',
        '      _button = new ButtonMax(ButtonRogueSoul1,Screens.titleButtons2,"",490,465,_clickRogueSoul1);\n'
        "      _button.visible = false;\n"
        "      _button.mouseEnabled = false;\n"
        "      _button.mouseChildren = false;\n"
        "      _button.buttonMode = false;\n"
        "      _button.enabled = false;",
        "Menu hide ButtonRogueSoul1",
    )
    source = _replace_exact(
        source,
        '      _button = new ButtonMax(ButtonFreeSoulons,Screens.map,"",400,0,_clickFreeSoulons);',
        '      _button = new ButtonMax(ButtonFreeSoulons,Screens.map,"",400,0,_clickFreeSoulons);\n'
        "      _button.visible = false;\n"
        "      _button.mouseEnabled = false;\n"
        "      _button.mouseChildren = false;\n"
        "      _button.buttonMode = false;\n"
        "      _button.enabled = false;",
        "Menu hide ButtonFreeSoulons",
    )
    source = _replace_exact(
        source,
        "      private static function _clickFacebookLink(e:MouseEvent) : void\n"
        "      {\n"
        '         var url:String = "http://www.facebook.com/pages/SoulGame/266899053408193";\n'
        "         var request:URLRequest = new URLRequest(url);\n"
        '         navigateToURL(request,"_blank");\n'
        "      }\n"
        "      \n"
        "      private static function _clickFreeSoulons(e:MouseEvent) : void\n"
        "      {\n"
        "         Screens.freeSoulons.show(Global.stage,0,0,true);\n"
        "         Screens.freeSoulons.slide(0,-180);\n"
        "      }",
        "      private static function _clickFacebookLink(e:MouseEvent) : void\n"
        "      {\n"
        "      }\n"
        "      \n"
        "      private static function _clickFreeSoulons(e:MouseEvent) : void\n"
        "      {\n"
        "      }",
        "Menu strip _clickFacebookLink and _clickFreeSoulons",
    )
    source = _replace_exact(
        source,
        "      private static function _clickRogueSoul1(e:MouseEvent) : void\n"
        "      {\n"
        '         var url:String = "http://www.notdoppler.com/roguesoul.php?ref=roguesoul2";\n'
        "         var request:URLRequest = new URLRequest(url);\n"
        '         navigateToURL(request,"_blank");\n'
        "      }",
        "      private static function _clickRogueSoul1(e:MouseEvent) : void\n"
        "      {\n"
        "      }",
        "Menu strip _clickRogueSoul1",
    )
    source = _replace_exact(
        source,
        "         Screens.confirmBuySkin.show(Global.stage,pButtonSkin.x,pButtonSkin.y - 50,true);\n"
        "         Screens.confirmBuySkin.x = Maths.limit(Screens.confirmBuySkin.x,84,704);",
        "         var targetX:Number = Maths.limit(pButtonSkin.x,84,704);\n"
        "         Screens.confirmBuySkin.show(Global.stage,targetX,pButtonSkin.y - 50,true);",
        "Menu.askConfirmSkin clamp before show",
    )
    old_surv = (
        "      private static function _checkSurvival() : void\n"
        "      {\n"
        "         SurvivalStats.unlocked = false;\n"
        "         if(!SurvivalStats.unlocked)"
    )
    new_surv = (
        "      private static function _checkSurvival() : void\n"
        "      {\n"
        "         if(!SurvivalStats.unlocked)"
    )
    source = _replace_exact(source, old_surv, new_surv, "src.interfaces.Menu._checkSurvival")

    old_secret = (
        "      private static function _displayCreditsSecret() : void\n"
        "      {\n"
        "         var cut:MovieClip = new CreditSecret();\n"
        "         Global.stage.addChild(cut);\n"
        "         cut.play();\n"
        "         Sounds.playCreditMusic();\n"
        "      }"
    )
    new_secret = (
        "      private static function _displayCreditsSecret() : void\n"
        "      {\n"
        "         var cut:MovieClip = new CreditSecret();\n"
        "         var host:DisplayObjectContainer = Global.uiRoot != null ? Global.uiRoot : Global.stage;\n"
        "         cut.x = Global.centerOffsetX;\n"
        "         cut.scrollRect = new Rectangle(0,0,800,600);\n"
        "         host.addChild(cut);\n"
        "         cut.play();\n"
        "         Sounds.playCreditMusic();\n"
        "      }"
    )
    source = _replace_exact(source, old_secret, new_secret, "Menu._displayCreditsSecret")

    source = _replace_exact(
        source,
        "         Global.main.x = 0;\n"
        "         Global.main.y = 0;",
        "         Global.main.x = Global.viewportX;\n"
        "         Global.main.y = Global.viewportY;",
        "Menu.initialize Global.main anchor",
    )

    source = _replace_exact(
        source,
        '         var mask:MovieClip = new ScreensMask();\n'
        '         Service.setClip(mask,{"alpha":0.02},Global.stage);',
        "         var mask:MovieClip = new ScreensMask();\n"
        "         var maskHost:DisplayObjectContainer = Global.uiRoot != null ? Global.uiRoot : Global.stage;\n"
        "         Service.setClip(mask,{\n"
        '            "alpha":0.02,\n'
        '            "x":-20,\n'
        '            "y":-20,\n'
        '            "width":Global.viewWidth + 40,\n'
        '            "height":640\n'
        "         },maskHost);",
        "Menu._unlockNextPath mask",
    )

    return _replace_exact(
        source,
        "      private static function _updateInfo(e:Event = null) : void",
        "      public static function refreshInfo() : void\n"
        "      {\n"
        "         try\n"
        "         {\n"
        "            _updateInfo();\n"
        "         }\n"
        "         catch(err:Error)\n"
        "         {\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _updateInfo(e:Event = null) : void",
        "Menu.refreshInfo",
    )


def _patch_cutscene_manager(source: str) -> str:
    """Host cutscenes in Global.uiRoot with full-viewport #0A0908 backdrop, centered 800x600 scrollRect, and updateLayout()."""
    source = _replace_exact(
        source,
        "   import flash.events.*;\n",
        "   import flash.events.*;\n"
        "   import flash.geom.Rectangle;\n",
        "CutsceneManager imports",
    )
    source = _replace_exact(
        source,
        "      private static var _cutscene:MovieClip;",
        "      private static var _cutscene:MovieClip;\n"
        "      \n"
        "      private static var _wrapper:Sprite;\n"
        "      \n"
        "      private static var _holder:Sprite;",
        "CutsceneManager fields",
    )
    source = _replace_exact(
        source,
        "         _cutscene = new pClass();\n"
        "         Global.stage.addChild(_cutscene);",
        "         _cutscene = new pClass();\n"
        "         var host:DisplayObjectContainer = Global.uiRoot != null ? Global.uiRoot : Global.stage;\n"
        "         if(_wrapper != null && _wrapper.parent != null)\n"
        "         {\n"
        "            _wrapper.parent.removeChild(_wrapper);\n"
        "         }\n"
        "         _wrapper = new Sprite();\n"
        "         _holder = new Sprite();\n"
        "         _wrapper.addChild(_holder);\n"
        "         _holder.addChild(_cutscene);\n"
        "         host.addChild(_wrapper);\n"
        "         updateLayout();",
        "CutsceneManager.create attach",
    )
    old_stop = (
        "      private static function _stop(e:Event) : void\n"
        "      {\n"
        "         Global.stage.removeChild(_cutscene);\n"
        "         Sounds.stopCutscenes();\n"
        "         _function();\n"
        "         _cutscene.removeEventListener(AnimationEvent.COMPLETE,_stop);\n"
        "         _cutscene.stop();\n"
        "         _cutscene = null;\n"
        "      }"
    )
    new_stop = (
        "      public static function updateLayout() : void\n"
        "      {\n"
        "         if(_wrapper != null)\n"
        "         {\n"
        "            _wrapper.graphics.clear();\n"
        "            _wrapper.graphics.beginFill(657672,1);\n"
        "            _wrapper.graphics.drawRect(-20,-20,Global.viewWidth + 40,640);\n"
        "            _wrapper.graphics.endFill();\n"
        "         }\n"
        "         if(_holder != null)\n"
        "         {\n"
        "            _holder.x = Global.centerOffsetX;\n"
        "            _holder.y = 0;\n"
        "            _holder.scrollRect = new Rectangle(0,0,800,600);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _stop(e:Event) : void\n"
        "      {\n"
        "         if(_wrapper != null && _wrapper.parent != null)\n"
        "         {\n"
        "            _wrapper.parent.removeChild(_wrapper);\n"
        "         }\n"
        "         else if(_cutscene != null && _cutscene.parent != null)\n"
        "         {\n"
        "            _cutscene.parent.removeChild(_cutscene);\n"
        "         }\n"
        "         Sounds.stopCutscenes();\n"
        "         _function();\n"
        "         _cutscene.removeEventListener(AnimationEvent.COMPLETE,_stop);\n"
        "         _cutscene.stop();\n"
        "         _cutscene = null;\n"
        "         _holder = null;\n"
        "         _wrapper = null;\n"
        "      }"
    )
    return _replace_exact(source, old_stop, new_stop, "CutsceneManager._stop/updateLayout")


def _patch_tooltip(source: str) -> str:
    """Attach tooltip container to Global.uiRoot and map mouse & linkedObject via localToGlobal/globalToLocal."""
    source = _replace_exact(
        source,
        "   import flash.events.Event;\n",
        "   import flash.events.Event;\n"
        "   import flash.geom.Point;\n",
        "Tooltip imports",
    )
    old_appear = (
        "      public function appear() : void\n"
        "      {\n"
        "         Global.stage.addChild(_container);\n"
        "         _container.addChild(this);"
    )
    new_appear = (
        "      public function appear() : void\n"
        "      {\n"
        "         var host:DisplayObjectContainer = Global.uiRoot != null ? Global.uiRoot : Global.stage;\n"
        "         host.addChild(_container);\n"
        "         _container.addChild(this);"
    )
    source = _replace_exact(source, old_appear, new_appear, "Tooltip.appear host")

    old_pos = (
        "         if(this._stickToMouse)\n"
        "         {\n"
        "            Global.stage.addEventListener(Event.ENTER_FRAME,this._followMouse);\n"
        "         }\n"
        "         else if(this._linkedObject)\n"
        "         {\n"
        "            x = Service.x(this._linkedObject) + this._xDecay;\n"
        "            y = Service.y(this._linkedObject) + this._yDecay;\n"
        "         }"
    )
    new_pos = (
        "         if(this._stickToMouse)\n"
        "         {\n"
        "            this._followMouse(null);\n"
        "            Global.stage.addEventListener(Event.ENTER_FRAME,this._followMouse);\n"
        "         }\n"
        "         else if(this._linkedObject)\n"
        "         {\n"
        "            var globalPt:Point = this._linkedObject.localToGlobal(new Point(0,0));\n"
        "            var localPt:Point = _container.globalToLocal(globalPt);\n"
        "            x = localPt.x + this._xDecay;\n"
        "            y = localPt.y + this._yDecay;\n"
        "         }"
    )
    source = _replace_exact(source, old_pos, new_pos, "Tooltip.appear positioning")

    old_follow = (
        "      private function _followMouse(e:Event) : void\n"
        "      {\n"
        "         x = Global.stage.mouseX;\n"
        "         y = Global.stage.mouseY;\n"
        "      }\n"
        "      \n"
        "      private function _remove() : void\n"
        "      {\n"
        "         if(parent)\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }\n"
        "      }"
    )
    new_follow = (
        "      private function _followMouse(e:Event) : void\n"
        "      {\n"
        "         var pt:Point = _container.globalToLocal(new Point(Global.stage.mouseX,Global.stage.mouseY));\n"
        "         x = pt.x;\n"
        "         y = pt.y;\n"
        "      }\n"
        "      \n"
        "      private function _remove() : void\n"
        "      {\n"
        "         Global.stage.removeEventListener(Event.ENTER_FRAME,this._followMouse);\n"
        "         if(parent)\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_follow, new_follow, "Tooltip._followMouse/_remove")


def _patch_survival_result(source: str) -> str:
    """Subtract Screens.survivalResult.x/y in _transferCoin so centerOffsetX is not doubled."""
    old_block = (
        "            Service.setClip(coin,{\n"
        '               "x":Service.x(_content.soulon3),\n'
        '               "y":Service.y(_content.soulon3)\n'
        "            },_particles);"
    )
    new_block = (
        "            Service.setClip(coin,{\n"
        '               "x":Service.x(_content.soulon3) - Screens.survivalResult.x,\n'
        '               "y":Service.y(_content.soulon3) - Screens.survivalResult.y\n'
        "            },_particles);"
    )
    return _replace_exact(source, old_block, new_block, "SurvivalResult._transferCoin")


# ---------------------------------------------------------------------------
# Pass 2: Classes calling newly added Pass 1 methods (Game, Screens)
# ---------------------------------------------------------------------------


def _patch_game(source: str) -> str:
    """Store _sunEffect, expand _floor & sun position to Global.viewWidth, and expose updateLayout()."""
    source = _replace_exact(
        source,
        "      private var _floor:Block;",
        "      private var _floor:Block;\n"
        "      \n"
        "      private var _sunEffect:MovieClip;",
        "Game._sunEffect field",
    )
    source = _replace_exact(
        source,
        "         var sunEffect:MovieClip = null;\n"
        "         super._addGraphics();",
        "         super._addGraphics();",
        "Game._addGraphics remove local sunEffect",
    )
    source = _replace_exact(
        source,
        "         sunEffect = new SunEffect();",
        "         this._sunEffect = new SunEffect();",
        "Game._addGraphics init _sunEffect",
    )
    source = _replace_exact(
        source,
        "         Global.main.addChild(sunEffect);",
        "         Global.main.addChild(this._sunEffect);",
        "Game._addGraphics addChild _sunEffect",
    )
    old_geom = (
        "         sunEffect.x = 700;\n"
        "         sunEffect.y = 200;\n"
        "         this._floor.width = 1600;\n"
        "         this._floor.solidFloor = true;\n"
        "         this._floor.y = Physics.GROUND_Y;\n"
        "         this._floor.x = 400;"
    )
    new_geom = (
        "         this._sunEffect.x = Global.viewWidth - 100;\n"
        "         this._sunEffect.y = 200;\n"
        "         this._floor.width = Math.max(1600,Global.viewWidth * 2);\n"
        "         this._floor.solidFloor = true;\n"
        "         this._floor.y = Physics.GROUND_Y;\n"
        "         this._floor.x = Global.viewWidth * 0.5;"
    )
    source = _replace_exact(source, old_geom, new_geom, "Game._addGraphics floor/sun")

    old_end_cls = (
        "      public function get sequences() : Sprite\n"
        "      {\n"
        "         return this._sequences;\n"
        "      }"
    )
    new_end_cls = (
        "      public function updateLayout() : void\n"
        "      {\n"
        "         var child:DisplayObject = null;\n"
        "         if(this._floor != null)\n"
        "         {\n"
        "            this._floor.width = Math.max(1600,Global.viewWidth * 2);\n"
        "            this._floor.x = Global.viewWidth * 0.5;\n"
        "         }\n"
        "         if(this._sunEffect != null)\n"
        "         {\n"
        "            this._sunEffect.x = Global.viewWidth - 100;\n"
        "         }\n"
        "         if(Global.main != null)\n"
        "         {\n"
        "            for(var i:int = 0; i < Global.main.numChildren; i++)\n"
        "            {\n"
        "               child = Global.main.getChildAt(i);\n"
        "               if(child is Background)\n"
        "               {\n"
        "                  Background(child).updateLayout();\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public function get sequences() : Sprite\n"
        "      {\n"
        "         return this._sequences;\n"
        "      }"
    )
    return _replace_exact(source, old_end_cls, new_end_cls, "Game.updateLayout")


def _patch_screens(source: str) -> str:
    """Configure fullViewport / expandBackground flags and expose Screens.updateViewportLayout()."""
    source = _replace_exact(
        source,
        "   import flash.display.MovieClip;\n"
        "   import interfaces.Screen;\n",
        "   import flash.display.DisplayObject;\n"
        "   import flash.display.MovieClip;\n"
        "   import interfaces.Screen;\n"
        "   import system.Global;\n",
        "Screens imports",
    )
    old_ctor = (
        "      public static var victory:Screen = new ScreenVictory();\n"
        "      \n"
        "      public function Screens()\n"
        "      {\n"
        "         super();\n"
        "      }"
    )
    new_ctor = (
        "      public static var victory:Screen = new ScreenVictory();\n"
        "      \n"
        "      hud.fullViewport = true;\n"
        "      newData.fullViewport = true;\n"
        "      newMission.fullViewport = true;\n"
        "      title.expandBackground = true;\n"
        "      map.expandBackground = true;\n"
        "      shop.expandBackground = true;\n"
        "      skins.expandBackground = true;\n"
        "      soulbook.expandBackground = true;\n"
        "      progress.expandBackground = true;\n"
        "      challenges.expandBackground = true;\n"
        "      pause.expandBackground = true;\n"
        "      gameResult.expandBackground = true;\n"
        "      challengeResult.expandBackground = true;\n"
        "      survivalResult.expandBackground = true;\n"
        "      enterZone.expandBackground = true;\n"
        "      enterArena.expandBackground = true;\n"
        "      enterSurvival.expandBackground = true;\n"
        "      enterChallenge.expandBackground = true;\n"
        "      arenaComplete.expandBackground = true;\n"
        "      \n"
        "      public function Screens()\n"
        "      {\n"
        "         super();\n"
        "      }\n"
        "      \n"
        "      public static function updateViewportLayout() : void\n"
        "      {\n"
        "         var child:DisplayObject = null;\n"
        "         if(Global.uiRoot != null)\n"
        "         {\n"
        "            for(var i:int = 0; i < Global.uiRoot.numChildren; i++)\n"
        "            {\n"
        "               child = Global.uiRoot.getChildAt(i);\n"
        "               if(child is Screen)\n"
        "               {\n"
        "                  Screen(child).updateViewportLayout();\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_ctor, new_ctor, "Screens layout config")


# ---------------------------------------------------------------------------
# Pass 3: Entry point Main (viewport bootstrap, resize orchestrator, trainer bridge)
# ---------------------------------------------------------------------------


def _patch_main(source: str) -> str:
    """Initialize viewport, expand preloader/splash backgrounds, handle Event.RESIZE, and expose rsTrainer ExternalInterface bridge."""
    source = _replace_exact(
        source,
        "   import flash.display.MovieClip;\n",
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.display.Sprite;\n"
        "   import flash.external.ExternalInterface;\n"
        "   import flash.utils.Dictionary;\n",
        "Main flash imports",
    )
    source = _replace_exact(
        source,
        "   import interfaces.Preloader;\n",
        "   import interfaces.Preloader;\n"
        "   import interfaces.Screen;\n",
        "Main screen import",
    )
    source = _replace_exact(
        source,
        "   import src.game.Challenge;\n",
        "   import src.game.BonusManager;\n"
        "   import src.game.Challenge;\n"
        "   import src.game.SoulonsManager;\n",
        "Main game imports",
    )
    source = _replace_exact(
        source,
        "   import src.interfaces.Menu;\n",
        "   import src.interfaces.Menu;\n"
        "   import src.interfaces.Screens;\n",
        "Main interfaces imports",
    )
    source = _replace_exact(
        source,
        "   import src.system.StatsManager;\n",
        "   import src.system.StarsManager;\n"
        "   import src.system.StatsManager;\n"
        "   import src.system.Upgrades;\n",
        "Main system imports",
    )
    old_ctor = (
        "      private var _preloader:Preloader;\n"
        "      \n"
        "      public function Main()\n"
        "      {\n"
        "         super();\n"
        "         stop();\n"
        "         Global.stage = stage;\n"
        "         Global.main = this;\n"
        "         _game = new Game();\n"
        "         this._preloader = Service.findChild(this,Preloader) as Preloader;\n"
        "         GATracking.init(Global.stage);\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         ContextMenuManager.initialize();\n"
        "         KongregateAPI.loadAPI();\n"
        "         Global.stage.addEventListener(KeyboardEvent.KEY_DOWN,this._displayDomain);\n"
        "         this._loadGame();\n"
        "      }"
    )
    new_ctor = (
        "      private var _preloader:Preloader;\n"
        "      \n"
        "      private var _preloaderMetrics:Dictionary = new Dictionary(true);\n"
        "      \n"
        "      private var _initialized:Boolean = false;\n"
        "      \n"
        "      private var _splashLogo:MovieClip = null;\n"
        "      \n"
        "      private var _splashBackdrop:Sprite = null;\n"
        "      \n"
        "      private var _splashMetrics:Dictionary = new Dictionary(true);\n"
        "      \n"
        "      public function Main()\n"
        "      {\n"
        "         super();\n"
        "         stop();\n"
        "         Global.stage = stage;\n"
        "         Global.main = this;\n"
        "         Global.initViewport();\n"
        "         _game = new Game();\n"
        "         this._preloader = Service.findChild(this,Preloader) as Preloader;\n"
        "         if(this._preloader != null)\n"
        "         {\n"
        "            this._preloader.x = Global.centerOffsetX;\n"
        "            Screen.expandContainerBackgrounds(this._preloader,this._preloaderMetrics,false);\n"
        "         }\n"
        "         GATracking.init(Global.stage);\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         ContextMenuManager.initialize();\n"
        "         KongregateAPI.loadAPI();\n"
        "         Global.stage.addEventListener(Event.RESIZE,this._onStageResize);\n"
        "         Global.stage.addEventListener(KeyboardEvent.KEY_DOWN,this._displayDomain);\n"
        "         try\n"
        "         {\n"
        "            if(ExternalInterface.available)\n"
        "            {\n"
        '               ExternalInterface.addCallback("rsTrainer",this._handleTrainer);\n'
        "            }\n"
        "         }\n"
        "         catch(err:Error)\n"
        "         {\n"
        "         }\n"
        "         this._loadGame();\n"
        "      }"
    )
    source = _replace_exact(source, old_ctor, new_ctor, "Main constructor")

    source = _replace_exact(
        source,
        "         TweenLite.delayedCall(12,Sounds.notification.read,[0.5],true);\n"
        "      }",
        "         TweenLite.delayedCall(12,Sounds.notification.read,[0.5],true);\n"
        "         this._initialized = true;\n"
        "      }",
        "Main._initialize flag",
    )

    old_logos = (
        "      private function _playLogoSponsor() : void\n"
        "      {\n"
        "         Settings.volumeMax = 1;\n"
        "         var logo:MovieClip = new NotDopplerLogo();\n"
        "         logo.buttonMode = true;\n"
        "         stage.addChild(logo);\n"
        "         logo.play();\n"
        "         logo.addEventListener(AnimationEvent.COMPLETE,this._playLogoSoulGame,false,0,true);\n"
        "         logo.addEventListener(MouseEvent.CLICK,this._visitSponsor,false,0,true);\n"
        "      }\n"
        "      \n"
        "      private function _playLogoSoulGame(e:Event = null) : void\n"
        "      {\n"
        "         Settings.volumeMax = 1.5;\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         var logo:SoulGame2014 = new SoulGame2014();\n"
        "         stage.addChild(logo);\n"
        "         Global.stage.addEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "      }\n"
        "      \n"
        "      private function _pressPlay(e:MouseEvent = null) : void\n"
        "      {\n"
        "         Global.stage.removeEventListener(KeyboardEvent.KEY_DOWN,this._displayDomain);\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        '         GATracking.trackPage("/play");\n'
        "         this._playLogoSponsor();\n"
        "      }\n"
        "      \n"
        "      public function startIntro(e:Event = null) : void\n"
        "      {\n"
        "         Global.stage.removeEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "         CutsceneManager.create(Intro,this._initializeMenu);\n"
        "         var blackScreen:BlackScreen = new BlackScreen(0,30);\n"
        "      }"
    )
    new_logos = (
        "      private function _updateSplashLayout() : void\n"
        "      {\n"
        "         if(this._splashBackdrop != null && this._splashBackdrop.parent != null)\n"
        "         {\n"
        "            this._splashBackdrop.graphics.clear();\n"
        "            this._splashBackdrop.graphics.beginFill(203598,1);\n"
        "            this._splashBackdrop.graphics.drawRect(-20,-20,Global.viewWidth + 40,640);\n"
        "            this._splashBackdrop.graphics.endFill();\n"
        "         }\n"
        "         if(this._splashLogo != null && this._splashLogo.parent != null)\n"
        "         {\n"
        "            this._splashLogo.x = this._splashLogo is SoulGame2014 ? 400 + Global.centerOffsetX : Global.centerOffsetX;\n"
        "            Screen.expandContainerBackgrounds(this._splashLogo,this._splashMetrics,false);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _onSplashFrame(e:Event) : void\n"
        "      {\n"
        "         if(this._splashLogo != null && this._splashLogo.parent != null)\n"
        "         {\n"
        "            Screen.expandContainerBackgrounds(this._splashLogo,this._splashMetrics,false);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _onStageResize(e:Event = null) : void\n"
        "      {\n"
        "         Global.updateViewport();\n"
        "         if(this._preloader != null && this._preloader.parent == this)\n"
        "         {\n"
        "            this._preloader.x = Global.centerOffsetX;\n"
        "            Screen.expandContainerBackgrounds(this._preloader,this._preloaderMetrics,false);\n"
        "         }\n"
        "         this._updateSplashLayout();\n"
        "         if(this._initialized)\n"
        "         {\n"
        "            if(_game != null)\n"
        "            {\n"
        "               _game.updateLayout();\n"
        "            }\n"
        "            Screens.updateViewportLayout();\n"
        "            HudManager.updateLayout();\n"
        "            SoulonsManager.updateLayout();\n"
        "            CutsceneManager.updateLayout();\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _toBool(val:*) : Boolean\n"
        "      {\n"
        "         if(val is Boolean)\n"
        "         {\n"
        "            return Boolean(val);\n"
        "         }\n"
        "         if(val is Number)\n"
        "         {\n"
        "            return Number(val) != 0;\n"
        "         }\n"
        "         var s:String = String(val).toLowerCase();\n"
        '         return s == "true" || s == "1" || s == "yes" || s == "on";\n'
        "      }\n"
        "      \n"
        "      private function _handleTrainer(action:String, arg:* = null) : String\n"
        "      {\n"
        "         var val:Number = NaN;\n"
        "         var delta:int = 0;\n"
        "         try\n"
        "         {\n"
        "            switch(action)\n"
        "            {\n"
        '               case "setGodMode":\n'
        "                  Global.godMode = this._toBool(arg);\n"
        "                  break;\n"
        '               case "setInfiniteAmmo":\n'
        "                  Global.infiniteAmmo = this._toBool(arg);\n"
        "                  if(Global.infiniteAmmo && this._initialized && _game != null && _game.running && HudManager.nbProj < Upgrades.projMax)\n"
        "                  {\n"
        "                     HudManager.nbProj = Upgrades.projMax;\n"
        "                  }\n"
        "                  break;\n"
        '               case "setInfiniteStamina":\n'
        "                  Global.infiniteStamina = this._toBool(arg);\n"
        "                  break;\n"
        '               case "setScrollTempo":\n'
        "                  val = Number(arg);\n"
        "                  if(!isNaN(val))\n"
        "                  {\n"
        "                     if(val < 0.3)\n"
        "                     {\n"
        "                        val = 0.3;\n"
        "                     }\n"
        "                     else if(val > 1.5)\n"
        "                     {\n"
        "                        val = 1.5;\n"
        "                     }\n"
        "                     Global.scrollTempo = val;\n"
        "                  }\n"
        "                  break;\n"
        '               case "setFps":\n'
        "                  val = Number(arg);\n"
        "                  if(!isNaN(val) && Global.stage != null)\n"
        "                  {\n"
        "                     if(val < 8)\n"
        "                     {\n"
        "                        val = 8;\n"
        "                     }\n"
        "                     else if(val > 60)\n"
        "                     {\n"
        "                        val = 60;\n"
        "                     }\n"
        "                     Global.stage.frameRate = Math.round(val);\n"
        "                  }\n"
        "                  break;\n"
        '               case "addSoulons":\n'
        "                  if(this._initialized && arg != null)\n"
        "                  {\n"
        "                     val = Number(arg);\n"
        "                     if(!isNaN(val))\n"
        "                     {\n"
        "                        delta = int(val);\n"
        "                        SoulonsManager.total = Math.max(0,SoulonsManager.total + delta);\n"
        "                        SaveManager.saveRessource();\n"
        "                        Menu.refreshInfo();\n"
        "                     }\n"
        "                  }\n"
        "                  break;\n"
        '               case "addStars":\n'
        "                  if(this._initialized && arg != null)\n"
        "                  {\n"
        "                     val = Number(arg);\n"
        "                     if(!isNaN(val))\n"
        "                     {\n"
        "                        delta = int(val);\n"
        "                        StarsManager.total = Math.max(0,StarsManager.total + delta);\n"
        "                        SaveManager.saveRessource();\n"
        "                        Menu.refreshInfo();\n"
        "                     }\n"
        "                  }\n"
        "                  break;\n"
        '               case "triggerBonus":\n'
        "                  if(this._initialized && _game != null && _game.running && _game.rogue != null && arg != null)\n"
        "                  {\n"
        "                     val = Number(arg);\n"
        "                     if(!isNaN(val))\n"
        "                     {\n"
        "                        BonusManager.trigger(int(val));\n"
        "                     }\n"
        "                  }\n"
        "                  break;\n"
        '               case "refillArmor":\n'
        "                  if(this._initialized && _game != null && _game.running)\n"
        "                  {\n"
        "                     HudManager.nbArmor = 1 + Upgrades.armor;\n"
        "                  }\n"
        "                  break;\n"
        '               case "setWidescreen":\n'
        "                  Global.widescreen = this._toBool(arg);\n"
        "                  this._onStageResize();\n"
        "                  break;\n"
        '               case "getState":\n'
        "               default:\n"
        "                  break;\n"
        "            }\n"
        "         }\n"
        "         catch(err:Error)\n"
        "         {\n"
        "         }\n"
        "         var running:Boolean = _game != null && _game.running;\n"
        "         var fps:Number = Global.stage != null ? Global.stage.frameRate : 30;\n"
        "         var soulons:int = this._initialized ? SoulonsManager.total : 0;\n"
        "         var stars:int = this._initialized ? StarsManager.total : 0;\n"
        "         var nbArmor:int = this._initialized ? HudManager.nbArmor : 0;\n"
        "         var nbProj:int = this._initialized ? HudManager.nbProj : 0;\n"
        '         return "{\\"game\\":\\"rs2\\"" + ",\\"running\\":" + (running ? "true" : "false") + ",\\"godMode\\":" + (Global.godMode ? "true" : "false") + ",\\"infiniteAmmo\\":" + (Global.infiniteAmmo ? "true" : "false") + ",\\"infiniteStamina\\":" + (Global.infiniteStamina ? "true" : "false") + ",\\"scrollTempo\\":" + Math.round(Global.scrollTempo * 100) / 100 + ",\\"fps\\":" + Math.round(fps) + ",\\"widescreen\\":" + (Global.widescreen ? "true" : "false") + ",\\"viewWidth\\":" + Math.round(Global.viewWidth) + ",\\"soulons\\":" + soulons + ",\\"stars\\":" + stars + ",\\"nbArmor\\":" + nbArmor + ",\\"nbProj\\":" + nbProj + "}";\n'
        "      }\n"
        "      \n"
        "      private function _playLogoSponsor() : void\n"
        "      {\n"
        "         this._playLogoSoulGame();\n"
        "      }\n"
        "      \n"
        "      private function _playLogoSoulGame(e:Event = null) : void\n"
        "      {\n"
        "         Settings.volumeMax = 1.5;\n"
        "         if(this._splashLogo != null)\n"
        "         {\n"
        "            this._splashLogo.removeEventListener(Event.ENTER_FRAME,this._onSplashFrame);\n"
        "         }\n"
        "         this._splashBackdrop = null;\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         var logo:SoulGame2014 = new SoulGame2014();\n"
        "         var host:DisplayObjectContainer = Global.uiRoot != null ? Global.uiRoot : stage;\n"
        "         logo.x = 400 + Global.centerOffsetX;\n"
        "         this._splashLogo = logo;\n"
        "         this._splashMetrics = new Dictionary(true);\n"
        "         host.addChild(logo);\n"
        "         this._updateSplashLayout();\n"
        "         Global.stage.addEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "      }\n"
        "      \n"
        "      private function _pressPlay(e:MouseEvent = null) : void\n"
        "      {\n"
        "         Global.stage.removeEventListener(KeyboardEvent.KEY_DOWN,this._displayDomain);\n"
        "         if(this._preloader != null)\n"
        "         {\n"
        "            this._preloader.visible = false;\n"
        "            this._preloader.mouseEnabled = false;\n"
        "            this._preloader.mouseChildren = false;\n"
        "         }\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        '         GATracking.trackPage("/play");\n'
        "         this._playLogoSoulGame();\n"
        "      }\n"
        "      \n"
        "      public function startIntro(e:Event = null) : void\n"
        "      {\n"
        "         if(this._splashLogo != null)\n"
        "         {\n"
        "            this._splashLogo.removeEventListener(Event.ENTER_FRAME,this._onSplashFrame);\n"
        "         }\n"
        "         this._splashLogo = null;\n"
        "         this._splashBackdrop = null;\n"
        "         Global.stage.removeEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "         CutsceneManager.create(Intro,this._initializeMenu);\n"
        "         var blackScreen:BlackScreen = new BlackScreen(0,30);\n"
        "      }"
    )
    source = _replace_exact(source, old_logos, new_logos, "Main resize/trainer/splash")
    old_visit = (
        "      private function _visitSponsor(e:MouseEvent) : void\n"
        "      {\n"
        '         navigateToURL(new URLRequest("http://www.notdoppler.com/?ref=roguesoul2"),"_blank");\n'
        '         GATracking.trackEvent("Click Link","Sponsor","Splash");\n'
        "      }"
    )
    new_visit = (
        "      private function _visitSponsor(e:MouseEvent) : void\n"
        "      {\n"
        "      }"
    )
    return _replace_exact(source, old_visit, new_visit, "Main strip _visitSponsor")


# ---------------------------------------------------------------------------
# Complete Declarative Patch Registry (47 classes across 4 dependency passes)
# ---------------------------------------------------------------------------


PATCHES: tuple[PatchSpec, ...] = (
    # --- Pass 0: Foundation & standalone patches ---
    PatchSpec(
        patch_id="W1",
        class_name="system.Global",
        rel_script_path="system/Global.as",
        summary="NO_SCALE widescreen viewport manager, Global.uiRoot layer, cinema/letterbox framing, and static trainer flags",
        transform=_patch_system_global,
        must_contain=(
            "public static var godMode:Boolean = false;",
            "public static var infiniteAmmo:Boolean = false;",
            "public static var infiniteStamina:Boolean = false;",
            "public static var scrollTempo:Number = 1;",
            "public static function initViewport() : void",
            "public static function updateViewport() : void",
            "StageScaleMode.NO_SCALE",
            "public static function get uiRoot() : Sprite",
            "public static function get viewWidth() : Number",
        ),
        must_not_contain=(),
        pass_index=0,
    ),
    PatchSpec(
        patch_id="T1",
        class_name="com.google.analytics.external.JavascriptProxy",
        rel_script_path="com/google/analytics/external/JavascriptProxy.as",
        summary="Neutralize legacy Google Analytics ExternalInterface bridge and clear CDATA JS payloads",
        transform=_patch_ga_javascript_proxy,
        must_contain=(
            "public function isAvailable() : Boolean",
            "return false;",
            "return null;",
        ),
        must_not_contain=(
            "ExternalInterface",
            "window",
        ),
        pass_index=0,
    ),
    PatchSpec(
        patch_id="P2",
        class_name="sounds.SoundMax",
        rel_script_path="sounds/SoundMax.as",
        summary="Null-guard _channel in _checkEnd() and remove TweenEvent listeners properly in _endFade()",
        transform=_patch_sounds_soundmax,
        must_contain=(
            "if(this._channel)\n            {\n               this._channel.addEventListener(Event.SOUND_COMPLETE,this._checkEnd);",
            "this._tween.removeEventListener(TweenEvent.MOTION_CHANGE,this._applyFade);",
            "this._tween.removeEventListener(TweenEvent.MOTION_FINISH,this._endFade);",
            "this._isFading = false;",
        ),
        must_not_contain=(
            "this._tween.removeEventListener(Event.ENTER_FRAME,this._applyFade);",
        ),
        pass_index=0,
    ),
    PatchSpec(
        patch_id="P3",
        class_name="interfaces.ButtonFbShare",
        rel_script_path="interfaces/ButtonFbShare.as",
        summary='Hide Facebook Share promo buttons, strip share click handler, and keep "_blank" on _openPage',
        transform=_patch_button_fb_share,
        must_contain=(
            'navigateToURL(new URLRequest(url),"_blank");',
            "visible = false;",
            "mouseEnabled = false;",
            "mouseChildren = false;",
            '[Embed(source="/_assets/assets.swf", symbol="symbol1911")]',
        ),
        must_not_contain=(
            "navigateToURL(new URLRequest(url));",
            "facebook.com/share.php",
        ),
        pass_index=0,
    ),
    PatchSpec(
        patch_id="S1",
        class_name="logos.NotDopplerButton",
        rel_script_path="logos/NotDopplerButton.as",
        summary="Replace Preloader sponsor plaque with Duke Nguyen medieval gold plate; hide all other NotDoppler/MoreGames badges",
        transform=_patch_not_doppler_button,
        must_contain=(
            "DUKE NGUYEN",
            "Firmware & Systems",
            "https://anhducad1111.github.io",
            "notDopplerLogoLink",
            "interfaces::Preloader",
            "visible = false;",
            "mouseEnabled = false;",
            "mouseChildren = false;",
        ),
        must_not_contain=(
            "notdoppler.com",
        ),
        pass_index=0,
    ),
    PatchSpec(
        patch_id="S2",
        class_name="interfaces.ButtonExtLink",
        rel_script_path="interfaces/ButtonExtLink.as",
        summary="Hide external social link buttons (Facebook/Twitter/FreeSoulons bonuses) and disable outbound click navigation",
        transform=_patch_button_ext_link,
        must_contain=(
            "visible = false;",
            "mouseEnabled = false;",
            "mouseChildren = false;",
            "public static var hasClicked:Array = new Array();",
        ),
        must_not_contain=(
            'navigateToURL(new URLRequest(url),"_blank");',
        ),
        pass_index=0,
    ),
    PatchSpec(
        patch_id="P5",
        class_name="src.interfaces.Texts",
        rel_script_path="src/interfaces/Texts.as",
        summary="Fix off-by-one Survival trophy tooltip thresholds (TROPHY_SCORE[1..4], TROPHY_DISTANCE[1..4])",
        transform=_patch_texts_survival_tooltips,
        must_contain=(
            '"tooltipbestSurvivalScore0","Get " + SurvivalStats.TROPHY_SCORE[1]',
            '"tooltipbestSurvivalScore3","Get " + SurvivalStats.TROPHY_SCORE[4]',
            '"tooltipbestSurvivalDistance0","Run " + SurvivalStats.TROPHY_DISTANCE[1]',
            '"tooltipbestSurvivalDistance3","Run " + SurvivalStats.TROPHY_DISTANCE[4]',
        ),
        must_not_contain=(
            "SurvivalStats.TROPHY_SCORE[0]",
            "SurvivalStats.TROPHY_DISTANCE[0]",
        ),
        pass_index=0,
    ),
    # --- Pass 1: Core utilities, world/gameplay elements, bosses, HUD/screens/menu ---
    PatchSpec(
        patch_id="P1",
        class_name="utils.Service",
        rel_script_path="utils/Service.as",
        summary="Pure AS3 formatUsCurrency + uiRoot-preserving cleanContainer + Global.main/uiRoot-bounded x/y",
        transform=_patch_utils_service,
        must_contain=(
            "var negative:Boolean = pValue < 0;",
            "(len - i) % 3 == 0",
            'return negative ? "-" + result : result;',
            "Global.uiRoot",
            "pDOC.parent != Global.main",
        ),
        must_not_contain=(
            "CurrencyFormatter",
            "_cf.format",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W2",
        class_name="system.GameCore",
        rel_script_path="system/GameCore.as",
        summary="Anchor Global.main to (Global.viewportX, Global.viewportY) in _initialize()",
        transform=_patch_system_gamecore,
        must_contain=(
            "Global.main.x = Global.viewportX;",
            "Global.main.y = Global.viewportY;",
        ),
        must_not_contain=(
            "Global.main.x = 0;",
            "Global.main.y = 0;",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W3",
        class_name="effects.Effects",
        rel_script_path="effects/Effects.as",
        summary="Fix shake() y-axis typo and anchor/scale Global.main camera shakes by Global.viewScale",
        transform=_patch_effects_effects,
        must_contain=(
            "Global.viewScale",
            "Global.viewportX",
            "Global.viewportY",
            "pTarget.y = baseY;",
        ),
        must_not_contain=(
            "pTarget.y = pX;",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W4",
        class_name="src.elements.scrolling.Background",
        rel_script_path="src/elements/scrolling/Background.as",
        summary="Stretch static Bg3 and seamlessly tile Bg0..Bg2/Ground clones across up to 2400px with updateLayout()",
        transform=_patch_scrolling_background,
        must_contain=(
            "getDefinitionByName(getQualifiedClassName(pGraphic))",
            "public function updateLayout() : void",
            "Global.viewWidth",
            "this._loopWidth",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W5",
        class_name="src.elements.scrolling.Sequence",
        rel_script_path="src/elements/scrolling/Sequence.as",
        summary="Spawn sequences at Global.viewWidth and trigger completion at Global.viewWidth - width",
        transform=_patch_sequence,
        must_contain=(
            "x = Global.viewWidth;",
            "if(x < Global.viewWidth - width)",
        ),
        must_not_contain=(
            "x = 800;",
            "if(x < 800 - width)",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W6",
        class_name="src.game.SequenceManager",
        rel_script_path="src/game/SequenceManager.as",
        summary="Spawn campaign bosses at Global.viewWidth + 900 and extend createLoot() win delay for wide viewports",
        transform=_patch_sequence_manager,
        must_contain=(
            "Global.viewWidth + 900",
            "_delayWin.delayMin =",
        ),
        must_not_contain=(
            "Main.game.boss,1700",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W7",
        class_name="src.game.Arena",
        rel_script_path="src/game/Arena.as",
        summary="Spawn Arena bosses at Global.viewWidth + 900",
        transform=_patch_arena,
        must_contain=(
            "Global.viewWidth + 900",
        ),
        must_not_contain=(
            "Main.game.boss,1700",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W8",
        class_name="src.game.Survival",
        rel_script_path="src/game/Survival.as",
        summary="Spawn Survival transition sequences at Global.viewWidth",
        transform=_patch_survival,
        must_contain=(
            "seq.x = Global.viewWidth;",
        ),
        must_not_contain=(
            "seq.x = 800;",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W9",
        class_name="src.game.NpcGenerator",
        rel_script_path="src/game/NpcGenerator.as",
        summary="Spawn Town pedestrian NPCs at Global.viewWidth + 100",
        transform=_patch_npc_generator,
        must_contain=(
            "Global.viewWidth + 100",
        ),
        must_not_contain=(
            "npc.x = 900 +",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W10",
        class_name="effects.CloudsGenerator",
        rel_script_path="effects/CloudsGenerator.as",
        summary="Spawn clouds at Global.viewWidth + cloud.width and distribute initial clouds across viewport",
        transform=_patch_clouds_generator,
        must_contain=(
            "Global.viewWidth + cloud.width",
            "Global.viewWidth / 800",
        ),
        must_not_contain=(
            "cloud.x = 800 + cloud.width",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W11",
        class_name="src.elements.Prisoner",
        rel_script_path="src/elements/Prisoner.as",
        summary="Anchor HelpAlert to Global.viewWidth right edge and dismiss at Global.viewWidth + 30",
        transform=_patch_prisoner,
        must_contain=(
            "Global.viewWidth - this._helpAlert.width * 0.5",
            "_x < Global.viewWidth + 30",
        ),
        must_not_contain=(
            "800 - this._helpAlert.width",
            "_x < 830",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W12",
        class_name="src.elements.Item",
        rel_script_path="src/elements/Item.as",
        summary="Reparent collected items to Screens.hud / Global.uiRoot and expand magnet range to viewWidth - 100",
        transform=_patch_item,
        must_contain=(
            "Screens.hud.parent != null ? Screens.hud : Global.uiRoot",
            "_x <= Global.viewWidth - 100",
        ),
        must_not_contain=(
            "Global.stage.addChild(this);",
            "_x <= 700",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W13",
        class_name="src.elements.Gate",
        rel_script_path="src/elements/Gate.as",
        summary="Defer gate descent until Service.x(this) <= Math.max(800, Main.game.rogue.x + 650)",
        transform=_patch_gate,
        must_contain=(
            "Service.x(this) <= Math.max(800,Main.game.rogue.x + 650)",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W14",
        class_name="src.interactiveBoxes.Block",
        rel_script_path="src/interactiveBoxes/Block.as",
        summary="Use Service.x(this)/Service.y(this) for floor, roof, and wall collision math",
        transform=_patch_block,
        must_contain=(
            "Service.y(this) - height * 0.5",
            "Service.y(this) + height * 0.5",
            "Service.x(this)",
        ),
        must_not_contain=(
            "parent.parent.y",
            "parent.parent.x",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W15",
        class_name="src.interactiveBoxes.Rope",
        rel_script_path="src/interactiveBoxes/Rope.as",
        summary="Convert Rogue hang point via Global.main.localToGlobal before shape hitTestPoint",
        transform=_patch_rope,
        must_contain=(
            "Global.main.localToGlobal(new Point(rogue.x,rogue.y - Rogue.HANG_POINT_Y))",
            "this.hitTestPoint(hitPt.x,hitPt.y,true)",
        ),
        must_not_contain=(
            "this.hitTestPoint(pointX,pointY,true)",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W16",
        class_name="src.characters.Rogue",
        rel_script_path="src/characters/Rogue.as",
        summary="Widescreen rope hitTestPoint & right clamps + trainer godMode, infiniteAmmo, and infiniteStamina",
        transform=_patch_rogue,
        must_contain=(
            "Global.main.localToGlobal(new Point(x,y - HANG_POINT_Y))",
            "Global.viewWidth - 70",
            "Global.viewWidth - 40",
            "Global.godMode",
            "Global.infiniteAmmo",
            "Global.infiniteStamina",
        ),
        must_not_contain=(
            "x < 730",
            "x > 760",
            "Rope.lastRope.hitTestPoint(x,y - HANG_POINT_Y,true)",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W17",
        class_name="src.characters.Projectile",
        rel_script_path="src/characters/Projectile.as",
        summary="Use Service.x/y and widen _isOut() right bound to Global.viewWidth + 200",
        transform=_patch_projectile,
        must_contain=(
            "Service.x(this)",
            "_x > Global.viewWidth + 200",
        ),
        must_not_contain=(
            "parent.parent.x",
            "_x > 1000",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W18",
        class_name="src.characters.RogueProj",
        rel_script_path="src/characters/RogueProj.as",
        summary="Widen RogueProj._isOut() right bound to Math.max(1750, Global.viewWidth + 950)",
        transform=_patch_rogue_proj,
        must_contain=(
            "Math.max(1750,Global.viewWidth + 950)",
        ),
        must_not_contain=(
            "return x > 1750;",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="P6",
        class_name="src.characters.enemies.Enemy",
        rel_script_path="src/characters/enemies/Enemy.as",
        summary='Restore die1 ("a1"/"a4") and adapt sight, far-kill, and ranged reaction thresholds to Global.viewWidth',
        transform=_patch_enemy,
        must_contain=(
            'anime = rogue.moveIs("a1") || rogue.moveIs("a4") ? "die1" : "die2";',
            "this._sightPointX = Global.viewWidth + width;",
            "this._x > Global.viewWidth + 10",
            "Math.min(Global.viewWidth - 25,Math.max(775,Main.game.rogue.x + 650))",
        ),
        must_not_contain=(
            'rogue.moveIs("atk1")',
            'rogue.moveIs("atk4")',
            "this._sightPointX = 800 + width;",
            "this._x > 810",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W19",
        class_name="src.characters.enemies.Boss",
        rel_script_path="src/characters/enemies/Boss.as",
        summary="Host Boss life bar in Global.uiRoot centered at Global.viewWidth * 0.5",
        transform=_patch_boss,
        must_contain=(
            "Global.viewWidth * 0.5",
            "Global.uiRoot",
        ),
        must_not_contain=(
            "Global.stage.removeChild(this._lifeBar);",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W20",
        class_name="src.characters.enemies.Knight",
        rel_script_path="src/characters/enemies/Knight.as",
        summary="Adapt Knight jump-back, wave trigger, slash wrap, and right-edge clamp to Global.viewWidth",
        transform=_patch_knight,
        must_contain=(
            "Global.viewWidth - x",
            "Global.viewWidth - 40",
            "Global.viewWidth + 200",
            "Global.viewWidth - 30",
        ),
        must_not_contain=(
            "x > 770",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W21",
        class_name="src.characters.enemies.Engineer",
        rel_script_path="src/characters/enemies/Engineer.as",
        summary="Adapt Engineer bounds, alerts, hover/special centering, and wide charge power scaling",
        transform=_patch_engineer,
        must_contain=(
            "Global.viewWidth - 150",
            "(Global.viewWidth + 1252) / 54",
            "Global.viewWidth + 100",
            "Global.viewWidth * 0.5",
        ),
        must_not_contain=(
            "_sightPointX = 650;",
            "400 + 500 * -this._chargeDirection",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W22",
        class_name="src.characters.enemies.Wizard",
        rel_script_path="src/characters/enemies/Wizard.as",
        summary="Adapt Wizard right anchor, teleport spread, meteors, and wide beam scaling above 1100px",
        transform=_patch_wizard,
        must_contain=(
            "Global.viewWidth - 50",
            "Global.viewWidth > 1100",
            "Global.viewWidth / 1100",
            "Global.viewWidth - 300",
        ),
        must_not_contain=(
            "x > this.X_DEFAULT",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W23",
        class_name="effects.BlackScreen",
        rel_script_path="effects/BlackScreen.as",
        summary="Attach BlackScreen to Global.uiRoot and size to full Global.viewWidth + 40",
        transform=_patch_black_screen,
        must_contain=(
            "Global.uiRoot",
            "Global.viewWidth + 40",
        ),
        must_not_contain=(
            "Global.stage.addChild(this);",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W24",
        class_name="effects.FlashScreen",
        rel_script_path="effects/FlashScreen.as",
        summary="Redirect Global.stage FlashScreen to Global.uiRoot and size to full Global.viewWidth + 40",
        transform=_patch_flash_screen,
        must_contain=(
            "Global.uiRoot",
            "Global.viewWidth + 40",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W25",
        class_name="effects.LightParticle",
        rel_script_path="effects/LightParticle.as",
        summary="Bound LightParticle spawn/motion to logical viewport (Global.viewWidth + 10, 610)",
        transform=_patch_light_particle,
        must_contain=(
            "this._xMax = Global.viewWidth + 10;",
            "this._yMax = 610;",
        ),
        must_not_contain=(
            "Global.stage.stageWidth",
            "Global.stage.stageHeight",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W26",
        class_name="src.interfaces.HudManager",
        rel_script_path="src/interfaces/HudManager.as",
        summary="Pin right HUD counters & debug FPS/MEM to viewWidth, center _distCnt, add updateLayout(), sync infiniteAmmo",
        transform=_patch_hud_manager,
        must_contain=(
            "public static function updateLayout() : void",
            "Global.viewWidth - 800",
            "Global.viewWidth * 0.5",
            "Global.infiniteAmmo",
        ),
        must_not_contain=(
            "_distCnt.x = 400;",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W27",
        class_name="src.game.SoulonsManager",
        rel_script_path="src/game/SoulonsManager.as",
        summary="Center combo popup and bar at Global.viewWidth * 0.5 and expose updateLayout()",
        transform=_patch_soulons_manager,
        must_contain=(
            "public static function updateLayout() : void",
            "Global.viewWidth * 0.5",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W28",
        class_name="src.game.BonusManager",
        rel_script_path="src/game/BonusManager.as",
        summary="Center bonus InfoBox at Global.viewWidth * 0.5 and expose trigger(pIndex:int) for live trainer",
        transform=_patch_bonus_manager,
        must_contain=(
            "public static function trigger(pIndex:int) : void",
            "Global.viewWidth * 0.5",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="T2",
        class_name="src.game.ScrollingManager",
        rel_script_path="src/game/ScrollingManager.as",
        summary="Scale non-traveling scroll speed by Global.scrollTempo",
        transform=_patch_scrolling_manager,
        must_contain=(
            "(_speed + _boostValue) * Global.scrollTempo",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W29",
        class_name="interfaces.Screen",
        rel_script_path="interfaces/Screen.as",
        summary="Route root screens to Global.uiRoot, center screens, expand full-bleed backgrounds & rails, and size viewport mask",
        transform=_patch_screen,
        must_contain=(
            "public var fullViewport:Boolean = false;",
            "public var clipTo800:Boolean = false;",
            "public var expandBackground:Boolean = false;",
            "public static function expandContainerBackgrounds(",
            "public function updateViewportLayout() : void",
            "Global.centerOffsetX",
            "new Rectangle(0,0,800,600)",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="P4",
        class_name="src.interfaces.Menu",
        rel_script_path="src/interfaces/Menu.as",
        summary="Fix _checkSurvival + hide RS1/FreeSoulons promos + clamp confirmBuySkin + host CreditSecret/mask in uiRoot + add refreshInfo()",
        transform=_patch_menu,
        must_contain=(
            "private static function _checkSurvival() : void\n      {\n         if(!SurvivalStats.unlocked)",
            "var targetX:Number = Maths.limit(pButtonSkin.x,84,704);",
            "public static function refreshInfo() : void",
            "Global.main.x = Global.viewportX;",
            "Global.uiRoot",
            "_button.visible = false;",
            "_button.mouseEnabled = false;",
            "_button.mouseChildren = false;",
        ),
        must_not_contain=(
            "SurvivalStats.unlocked = false;",
            "notdoppler.com",
            "facebook.com",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="S4",
        class_name="src.system.ContextMenuManager",
        rel_script_path="src/system/ContextMenuManager.as",
        summary="Remove NotDoppler context menu link and credit SoulGame Studio alongside Duke Nguyen portfolio and GitHub",
        transform=_patch_context_menu_manager,
        must_contain=(
            "SoulGame Studio",
            "Duke Nguyen",
            "https://anhducad1111.github.io",
            "https://github.com/anhducad1111",
        ),
        must_not_contain=(
            "notdoppler.com",
            "More Games",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W30",
        class_name="src.game.CutsceneManager",
        rel_script_path="src/game/CutsceneManager.as",
        summary="Host cutscenes in Global.uiRoot with dark full-viewport backdrop, centered 800x600 scrollRect, and updateLayout()",
        transform=_patch_cutscene_manager,
        must_contain=(
            "public static function updateLayout() : void",
            "Global.centerOffsetX",
            "new Rectangle(0,0,800,600)",
            "Global.uiRoot",
        ),
        must_not_contain=(
            "Global.stage.addChild(_cutscene);",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W31",
        class_name="interfaces.Tooltip",
        rel_script_path="interfaces/Tooltip.as",
        summary="Attach tooltip container to Global.uiRoot and map mouse & linkedObject coordinates via localToGlobal/globalToLocal",
        transform=_patch_tooltip,
        must_contain=(
            "Global.uiRoot",
            "localToGlobal(new Point(0,0))",
            "_container.globalToLocal(",
        ),
        must_not_contain=(
            "Global.stage.addChild(_container);",
        ),
        pass_index=1,
    ),
    PatchSpec(
        patch_id="W32",
        class_name="src.interfaces.SurvivalResult",
        rel_script_path="src/interfaces/SurvivalResult.as",
        summary="Fix _transferCoin origin by subtracting Screens.survivalResult.x/y to prevent doubled centerOffsetX",
        transform=_patch_survival_result,
        must_contain=(
            "Service.x(_content.soulon3) - Screens.survivalResult.x",
            "Service.y(_content.soulon3) - Screens.survivalResult.y",
        ),
        must_not_contain=(),
        pass_index=1,
    ),
    # --- Pass 2: Managers referencing newly added Pass 1 methods ---
    PatchSpec(
        patch_id="W33",
        class_name="src.game.Game",
        rel_script_path="src/game/Game.as",
        summary="Store _sunEffect, scale _floor & sun position to Global.viewWidth, and expose updateLayout()",
        transform=_patch_game,
        must_contain=(
            "public function updateLayout() : void",
            "Math.max(1600,Global.viewWidth * 2)",
            "Global.viewWidth - 100",
            "Background(child).updateLayout()",
        ),
        must_not_contain=(
            "this._floor.width = 1600;",
        ),
        pass_index=2,
    ),
    PatchSpec(
        patch_id="W34",
        class_name="src.interfaces.Screens",
        rel_script_path="src/interfaces/Screens.as",
        summary="Enable fullViewport and full-bleed expandBackground flags on menu screens and expose Screens.updateViewportLayout()",
        transform=_patch_screens,
        must_contain=(
            "hud.fullViewport = true;",
            "title.expandBackground = true;",
            "map.expandBackground = true;",
            "shop.expandBackground = true;",
            "skins.expandBackground = true;",
            "soulbook.expandBackground = true;",
            "progress.expandBackground = true;",
            "challenges.expandBackground = true;",
            "pause.expandBackground = true;",
            "gameResult.expandBackground = true;",
            "challengeResult.expandBackground = true;",
            "survivalResult.expandBackground = true;",
            "enterZone.expandBackground = true;",
            "enterArena.expandBackground = true;",
            "enterSurvival.expandBackground = true;",
            "enterChallenge.expandBackground = true;",
            "arenaComplete.expandBackground = true;",
            "public static function updateViewportLayout() : void",
        ),
        must_not_contain=(
            "title.clipTo800 = true;",
            "titleButtons2.clipTo800 = true;",
            "map.clipTo800 = true;",
            "skins.clipTo800 = true;",
            "arenaComplete.clipTo800 = true;",
        ),
        pass_index=2,
    ),
    PatchSpec(
        patch_id="S3",
        class_name="ScreenTitleButtons2",
        rel_script_path="ScreenTitleButtons2.as",
        summary="Hide Facebook/Twitter social icons and orphaned MoreGames barrel on ScreenTitleButtons2 while preserving SoulGame logo",
        transform=_patch_screen_title_buttons2,
        must_contain=(
            "this.__id187_.visible = false;",
            "this.__id188_.visible = false;",
            "ch.visible = false;",
        ),
        must_not_contain=(
            "facebook.com",
            "twitter.com",
        ),
        pass_index=2,
    ),
    # --- Pass 3: Entry point Main orchestrating viewport, resize, and rsTrainer bridge ---
    PatchSpec(
        patch_id="W35",
        class_name="src.Main",
        rel_script_path="src/Main.as",
        summary='Bootstrap Global.initViewport(), skip NotDoppler splash, expand preloader/splash backgrounds, wire Event.RESIZE, and register "rsTrainer"',
        transform=_patch_main,
        must_contain=(
            "Global.initViewport();",
            "Screen.expandContainerBackgrounds(",
            "203598",
            "Event.RESIZE",
            'ExternalInterface.addCallback("rsTrainer",this._handleTrainer);',
            "private function _handleTrainer(action:String, arg:* = null) : String",
            'case "setGodMode":',
            'case "setWidescreen":',
            'case "triggerBonus":',
            "BonusManager.trigger",
            "Menu.refreshInfo()",
            "this._playLogoSoulGame();",
        ),
        must_not_contain=(
            "logo.scrollRect = new Rectangle(0,0,800,600);",
            "new NotDopplerLogo()",
            "notdoppler.com",
        ),
        pass_index=3,
    ),
)


def sha256_file(path: Path) -> str:
    """Compute lowercase hexadecimal SHA-256 digest of a file."""
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def run_ffdec(ffdec_jar: Path, args: list[str], step_name: str) -> subprocess.CompletedProcess[str]:
    """Run JPEXS FFDec and strictly fail on non-zero exit or compiler error output."""
    cmd = ["java", "-jar", str(ffdec_jar), *args]
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    combined = "\n".join(part for part in (proc.stdout, proc.stderr) if part)
    if proc.returncode != 0:
        raise RuntimeError(
            f"FFDec step '{step_name}' failed with exit code {proc.returncode}.\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    match = FFDEC_ERROR_PATTERN.search(combined)
    if match:
        raise RuntimeError(
            f"FFDec step '{step_name}' reported compiler/runtime error ('{match.group(0)}').\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    return proc


def resolve_ffdec_jar(cli_value: Path | None) -> Path:
    """Locate ffdec.jar from CLI flag, environment variable, or known tool path."""
    if cli_value is not None:
        if not cli_value.is_file():
            raise FileNotFoundError(f"FFDec jar not found at --ffdec path: {cli_value}")
        return cli_value

    env_val = os.environ.get("FFDEC_JAR")
    if env_val:
        env_path = Path(env_val)
        if env_path.is_file():
            return env_path
        raise FileNotFoundError(f"FFDEC_JAR does not exist: {env_path}")

    for candidate in DEFAULT_FFDEC_CANDIDATES:
        if candidate.is_file():
            return candidate

    raise FileNotFoundError(
        "Unable to locate ffdec.jar. Pass --ffdec <path> or set FFDEC_JAR."
    )


def verify_patched_swf(
    ffdec_jar: Path,
    patched_swf: Path,
    patches: tuple[PatchSpec, ...],
    export_dest: Path | None = None,
) -> int:
    """Re-export all patched classes and validate script count and decompiled code."""
    dump_proc = run_ffdec(ffdec_jar, ["-dumpAS3", str(patched_swf)], "dumpAS3")
    script_lines = [line for line in dump_proc.stdout.splitlines() if line.strip()]
    script_count = len(script_lines)
    if script_count != EXPECTED_SCRIPT_COUNT:
        raise RuntimeError(
            f"AS3 script count mismatch: expected {EXPECTED_SCRIPT_COUNT}, got {script_count}"
        )

    class_list = ",".join(spec.class_name for spec in patches)
    with tempfile.TemporaryDirectory(prefix="rs2_swf_verify_") as tmp_name:
        verify_dir = Path(tmp_name)
        run_ffdec(
            ffdec_jar,
            ["-selectclass", class_list, "-export", "script", str(verify_dir), str(patched_swf)],
            "verify-export",
        )
        scripts_root = verify_dir / "scripts"
        for spec in patches:
            reexported_path = scripts_root / spec.rel_script_path
            if not reexported_path.is_file():
                raise RuntimeError(
                    f"[{spec.patch_id}] Re-exported script missing: {reexported_path}"
                )
            content = reexported_path.read_text(encoding="utf-8")
            for required in spec.must_contain:
                if required not in content:
                    raise RuntimeError(
                        f"[{spec.patch_id}] {spec.class_name} verification failed: "
                        f"missing expected snippet:\n{required}"
                    )
            for forbidden in spec.must_not_contain:
                if forbidden in content:
                    raise RuntimeError(
                        f"[{spec.patch_id}] {spec.class_name} verification failed: "
                        f"unexpected legacy snippet still present:\n{forbidden}"
                    )

        if export_dest is not None:
            if export_dest.exists():
                shutil.rmtree(export_dest)
            shutil.copytree(scripts_root, export_dest)

    return script_count


def build_patched_swf(
    input_swf: Path,
    output_swf: Path,
    ffdec_jar: Path,
    export_verified_dir: Path | None = None,
    strict_orig_hash: bool = True,
) -> tuple[str, str, int]:
    """Export target scripts, apply all patches in dependency passes via FFDec -replace, and verify output."""
    input_resolved = input_swf.resolve()
    output_resolved = output_swf.resolve()

    if not input_resolved.is_file():
        raise FileNotFoundError(f"Original SWF not found: {input_resolved}")
    if input_resolved == output_resolved:
        raise ValueError("Refusing to overwrite original SWF archive in-place.")

    orig_sha_before = sha256_file(input_resolved)
    if strict_orig_hash and orig_sha_before != EXPECTED_ORIGINAL_SHA256:
        raise RuntimeError(
            f"Original SWF SHA-256 mismatch!\n"
            f"  Expected: {EXPECTED_ORIGINAL_SHA256}\n"
            f"  Actual:   {orig_sha_before}"
        )

    class_list = ",".join(spec.class_name for spec in PATCHES)

    with tempfile.TemporaryDirectory(prefix="rs2_swf_build_") as tmp_name:
        tmp_dir = Path(tmp_name)
        export_dir = tmp_dir / "orig_scripts"
        patched_dir = tmp_dir / "patched_scripts"
        patched_dir.mkdir(parents=True)

        print(f"[1/4] Exporting {len(PATCHES)} baseline classes from {input_resolved.name}...")
        run_ffdec(
            ffdec_jar,
            ["-selectclass", class_list, "-export", "script", str(export_dir), str(input_resolved)],
            "export-baseline",
        )

        pass_groups: dict[int, list[tuple[PatchSpec, Path]]] = {}
        print(f"[2/4] Applying {len(PATCHES)} surgical AS3 patches...")
        for spec in PATCHES:
            orig_as = export_dir / "scripts" / spec.rel_script_path
            if not orig_as.is_file():
                raise FileNotFoundError(f"Exported baseline script missing: {orig_as}")
            raw_text = orig_as.read_text(encoding="utf-8")
            patched_text = spec.transform(raw_text)
            dest_as = patched_dir / spec.rel_script_path
            dest_as.parent.mkdir(parents=True, exist_ok=True)
            dest_as.write_bytes(patched_text.replace("\n", "\r\n").encode("utf-8"))
            pass_groups.setdefault(spec.pass_index, []).append((spec, dest_as))
            print(f"      - [{spec.patch_id}] {spec.class_name}: {spec.summary}")

        ordered_passes = sorted(pass_groups.keys())
        print(
            f"[3/4] Recompiling patched AS3 classes via FFDec -replace "
            f"({len(ordered_passes)} dependency passes)..."
        )
        current_swf = input_resolved
        for pass_idx in ordered_passes:
            entries = pass_groups[pass_idx]
            replace_args: list[str] = []
            for spec, dest_as in entries:
                replace_args.extend([spec.class_name, str(dest_as)])
            next_swf = tmp_dir / f"rogue-soul-2-game.pass{pass_idx}.swf"
            print(f"      - Pass {pass_idx}: compiling {len(entries)} class(es)...")
            run_ffdec(
                ffdec_jar,
                ["-replace", str(current_swf), str(next_swf), *replace_args],
                f"replace-scripts-pass{pass_idx}",
            )
            if not next_swf.is_file():
                raise RuntimeError(
                    f"FFDec -replace pass {pass_idx} completed without producing output SWF."
                )
            current_swf = next_swf

        staged_swf = current_swf

        print("[4/4] Verifying AS3 script count and re-decompiled bytecode...")
        script_count = verify_patched_swf(
            ffdec_jar=ffdec_jar,
            patched_swf=staged_swf,
            patches=PATCHES,
            export_dest=export_verified_dir,
        )

        output_resolved.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(staged_swf, output_resolved)

    orig_sha_after = sha256_file(input_resolved)
    if orig_sha_after != orig_sha_before:
        raise RuntimeError("CRITICAL: Original SWF hash changed during build!")

    patched_sha = sha256_file(output_resolved)
    return orig_sha_before, patched_sha, script_count


def parse_args(argv: list[str]) -> argparse.Namespace:
    repo_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(
        description="Build patched web SWF for Rogue Soul 2 from the original archive."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=repo_root / "rogue-soul-2-game.swf",
        help="Path to the unmodified archival SWF (never modified).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=repo_root / "web" / "public" / "game" / "rogue-soul-2-game.swf",
        help="Path to write the verified patched SWF.",
    )
    parser.add_argument(
        "--ffdec",
        type=Path,
        default=None,
        help="Path to JPEXS ffdec.jar (overrides FFDEC_JAR env var).",
    )
    parser.add_argument(
        "--export-verified-dir",
        type=Path,
        default=None,
        help="Optional directory to save re-exported verification scripts.",
    )
    parser.add_argument(
        "--allow-nonstandard-input",
        action="store_true",
        help="Skip expected original SWF SHA-256 check.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    try:
        ffdec_jar = resolve_ffdec_jar(args.ffdec)
        orig_sha, patched_sha, script_count = build_patched_swf(
            input_swf=args.input,
            output_swf=args.output,
            ffdec_jar=ffdec_jar,
            export_verified_dir=args.export_verified_dir,
            strict_orig_hash=not args.allow_nonstandard_input,
        )
    except Exception as exc:
        print(f"BUILD FAILED: {exc}", file=sys.stderr)
        return 1

    orig_size = args.input.stat().st_size
    patched_size = args.output.stat().st_size
    print("")
    print("BUILD & VERIFICATION SUCCEEDED")
    print(f"  Original SWF : {args.input.resolve()}")
    print(f"  Original Size: {orig_size:,} bytes")
    print(f"  Original SHA : {orig_sha}")
    print(f"  Patched SWF  : {args.output.resolve()}")
    print(f"  Patched Size : {patched_size:,} bytes")
    print(f"  Patched SHA  : {patched_sha}")
    print(f"  AS3 Scripts  : {script_count} (verified == {EXPECTED_SCRIPT_COUNT})")
    print(f"  Patches OK   : {len(PATCHES)}/{len(PATCHES)} ({', '.join(p.patch_id for p in PATCHES)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
