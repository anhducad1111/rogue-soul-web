#!/usr/bin/env python3
"""Reproducible SWF bytecode patch builder for Rogue Soul 1.

Author: Duke Nguyen <duc.nguyen@onethesis.com>

Applies four verified, surgical ActionScript 3.0 patch layers onto the
unmodified archival Rogue Soul 1 SWF (roguesoul.swf) using JPEXS FFDec:
  - Layer A: Ruffle compatibility & bugfix patches (MochiBot, Playtomic,
             NotDopplerButton pause guard, SoundMax fade cleanup).
  - Layer B: True non-zoom widescreen world expansion (NO_SCALE + Global.uiRoot
             architecture, seamless tiled backgrounds, dynamic HUD/screen layout,
             coordinate-safe hit testing and spawners).
  - Layer C: Live ExternalInterface trainer bridge ("rsTrainer") matching the
             unified web-host trainer protocol.
  - Layer D: Third-party portal ad/sponsor stripping, Duke Nguyen preloader
             sponsor plaque, NotDoppler splash skip, and ContextMenu update.

Performs automated post-build verification: zero FFDec errors, exact script
count preservation (792), re-decompiled bytecode assertions for every patched
class, and original archival SHA-256 integrity checks.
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
    "d374f9faf386c1a40ab2a4432f40b3753f488751462a923a2ce8d8991b34433e"
)
EXPECTED_SCRIPT_COUNT = 792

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
    layer: str
    tier: int
    class_name: str
    rel_script_path: str
    summary: str
    transform: Callable[[str], str]
    must_contain: tuple[str, ...]
    must_not_contain: tuple[str, ...]


def _replace_exact(text: str, old: str, new: str, label: str) -> str:
    """Replace an exact single occurrence, failing loudly if ambiguous or missing."""
    count = text.count(old)
    if count != 1:
        raise RuntimeError(
            f"Patch anchor '{label}' expected exactly 1 match, found {count}"
        )
    return text.replace(old, new, 1)


# ---------------------------------------------------------------------------
# Layer A: Ruffle Compatibility & Bugfix Transforms
# ---------------------------------------------------------------------------


def _patch_mochi_bot(source: str) -> str:
    """Disable legacy MochiBot HTTP beacon to eliminate dead-domain IOErrorEvents."""
    old_body = (
        "      public static function track(parent:Sprite, tag:String) : MochiBot\n"
        "      {\n"
        '         if(Security.sandboxType == "localWithFile")\n'
        "         {\n"
        "            return null;\n"
        "         }\n"
        "         var self:MochiBot = new MochiBot();\n"
        "         parent.addChild(self);\n"
        '         Security.allowDomain("*");\n'
        '         Security.allowInsecureDomain("*");\n'
        '         var server:String = "http://core.mochibot.com/my/core.swf";\n'
        "         var lv:URLVariables = new URLVariables();\n"
        '         lv["sb"] = Security.sandboxType;\n'
        '         lv["v"] = Capabilities.version;\n'
        '         lv["swfid"] = tag;\n'
        '         lv["mv"] = "8";\n'
        '         lv["fv"] = "9";\n'
        "         var url:String = self.root.loaderInfo.loaderURL;\n"
        '         if(url.indexOf("http") == 0)\n'
        "         {\n"
        '            lv["url"] = url;\n'
        "         }\n"
        "         else\n"
        "         {\n"
        '            lv["url"] = "local";\n'
        "         }\n"
        "         var req:URLRequest = new URLRequest(server);\n"
        '         req.contentType = "application/x-www-form-urlencoded";\n'
        "         req.method = URLRequestMethod.POST;\n"
        "         req.data = lv;\n"
        "         var loader:Loader = new Loader();\n"
        "         self.addChild(loader);\n"
        "         loader.load(req);\n"
        "         return self;\n"
        "      }"
    )
    new_body = (
        "      public static function track(parent:Sprite, tag:String) : MochiBot\n"
        "      {\n"
        "         return null;\n"
        "      }"
    )
    return _replace_exact(source, old_body, new_body, "mochi.MochiBot.track")


def _patch_playtomic_log(source: str) -> str:
    """Turn Playtomic View/Play/CustomMetric into clean no-ops."""
    source = _replace_exact(
        source,
        '      public static function View(swfid:int = 0, guid:String = "", apikey:String = "", loader:LoaderInfo = null) : void\n'
        "      {\n",
        '      public static function View(swfid:int = 0, guid:String = "", apikey:String = "", loader:LoaderInfo = null) : void\n'
        "      {\n"
        "         return;\n",
        "Playtomic.Log.View",
    )
    source = _replace_exact(
        source,
        "      public static function Play() : void\n"
        "      {\n"
        "         if(!Enabled)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         LevelCounters = new Array();\n"
        "         LevelAverages = new Array();\n"
        "         LevelRangeds = new Array();\n"
        '         Send("p/" + (Plays + 1),true);\n'
        "      }",
        "      public static function Play() : void\n"
        "      {\n"
        "         return;\n"
        "      }",
        "Playtomic.Log.Play",
    )
    source = _replace_exact(
        source,
        "      public static function CustomMetric(name:String, group:String = null, unique:Boolean = false) : void\n"
        "      {\n"
        "         if(!Enabled)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         if(group == null)\n"
        "         {\n"
        '            group = "";\n'
        "         }\n"
        "         if(unique)\n"
        "         {\n"
        "            if(Customs.indexOf(name) > -1)\n"
        "            {\n"
        "               return;\n"
        "            }\n"
        "            Customs.push(name);\n"
        "         }\n"
        '         Send("c/" + Clean(name) + "/" + Clean(group));\n'
        "      }",
        "      public static function CustomMetric(name:String, group:String = null, unique:Boolean = false) : void\n"
        "      {\n"
        "         return;\n"
        "      }",
        "Playtomic.Log.CustomMetric",
    )
    return source


def _patch_notdoppler_button(source: str) -> str:
    """Replace Preloader plaque with Duke Nguyen sponsor plate, hide all other NotDoppler/MoreGames badges & frames, keep Game.running guard."""
    return (
        "package logos\n"
        "{\n"
        "   import flash.display.DisplayObject;\n"
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.GradientType;\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.display.Sprite;\n"
        "   import flash.events.Event;\n"
        "   import flash.events.MouseEvent;\n"
        "   import flash.filters.DropShadowFilter;\n"
        "   import flash.geom.Matrix;\n"
        "   import flash.geom.Rectangle;\n"
        "   import flash.net.URLRequest;\n"
        "   import flash.net.navigateToURL;\n"
        "   import flash.text.TextField;\n"
        "   import flash.text.TextFormat;\n"
        "   import flash.text.TextFormatAlign;\n"
        "   import flash.utils.getQualifiedClassName;\n"
        "   import src.system.Game;\n"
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
        "      private var _deferredHideTries:int = 0;\n"
        "      \n"
        "      public function NotDopplerButton()\n"
        "      {\n"
        "         super();\n"
        "         this._clearOriginalChildren();\n"
        "         visible = false;\n"
        "         mouseEnabled = false;\n"
        "         mouseChildren = false;\n"
        "         buttonMode = false;\n"
        "         this.addEventListener(Event.ADDED_TO_STAGE,this._configure);\n"
        "         this.addEventListener(Event.REMOVED_FROM_STAGE,this._onRemovedFromStage);\n"
        "         if(parent != null)\n"
        "         {\n"
        "            this._configure();\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _onRemovedFromStage(e:Event) : void\n"
        "      {\n"
        "         this.removeEventListener(Event.FRAME_CONSTRUCTED,this._onDeferredHide);\n"
        "         this.removeEventListener(Event.ENTER_FRAME,this._onDeferredHide);\n"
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
        "      private function _hideOrphanedFrame() : Boolean\n"
        "      {\n"
        "         if(parent == null)\n"
        "         {\n"
        "            return false;\n"
        "         }\n"
        "         var cls:String = getQualifiedClassName(this);\n"
        "         var idx:int = parent.getChildIndex(this);\n"
        "         var i:int = 0;\n"
        "         var sib:DisplayObject = null;\n"
        "         var b:Rectangle = null;\n"
        "         var hiddenRods:int = 0;\n"
        '         if(cls == "notDopplerLogoLink")\n'
        "         {\n"
        "            for(i = 1; i <= 4; i++)\n"
        "            {\n"
        "               if(idx + i < parent.numChildren)\n"
        "               {\n"
        "                  sib = parent.getChildAt(idx + i);\n"
        "                  if(sib is Sprite && Sprite(sib).numChildren == 1 && Math.abs(sib.x - x) < 120 && Math.abs(sib.y - y) < 70)\n"
        "                  {\n"
        "                     sib.visible = false;\n"
        "                     sib.alpha = 0;\n"
        "                     Sprite(sib).mouseEnabled = false;\n"
        "                     Sprite(sib).mouseChildren = false;\n"
        "                  }\n"
        "               }\n"
        "            }\n"
        "            return idx + 4 < parent.numChildren;\n"
        "         }\n"
        '         if(cls == "Moregame2")\n'
        "         {\n"
        "            for(i = 0; i < parent.numChildren; i++)\n"
        "            {\n"
        "               sib = parent.getChildAt(i);\n"
        "               if(sib != null && sib != this && !(sib is DisplayObjectContainer))\n"
        "               {\n"
        "                  b = sib.getBounds(parent);\n"
        "                  if(b != null && b.left > 100 && b.right > 220)\n"
        "                  {\n"
        "                     sib.visible = false;\n"
        "                     sib.alpha = 0;\n"
        "                     hiddenRods++;\n"
        "                  }\n"
        "               }\n"
        "            }\n"
        "            return hiddenRods >= 2;\n"
        "         }\n"
        "         return true;\n"
        "      }\n"
        "      \n"
        "      private function _onDeferredHide(e:Event) : void\n"
        "      {\n"
        "         var done:Boolean = this._hideOrphanedFrame();\n"
        "         ++this._deferredHideTries;\n"
        "         if(done || this._deferredHideTries >= 20)\n"
        "         {\n"
        "            this.removeEventListener(Event.FRAME_CONSTRUCTED,this._onDeferredHide);\n"
        "            this.removeEventListener(Event.ENTER_FRAME,this._onDeferredHide);\n"
        "         }\n"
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
        "            this.addEventListener(MouseEvent.CLICK,this._navigateTo);\n"
        "            this.addEventListener(MouseEvent.ROLL_OVER,this._onHoverOver);\n"
        "            this.addEventListener(MouseEvent.ROLL_OUT,this._onHoverOut);\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            visible = false;\n"
        "            mouseEnabled = false;\n"
        "            mouseChildren = false;\n"
        "            buttonMode = false;\n"
        "            this._deferredHideTries = 0;\n"
        "            if(!this._hideOrphanedFrame())\n"
        "            {\n"
        "               this.removeEventListener(Event.FRAME_CONSTRUCTED,this._onDeferredHide);\n"
        "               this.removeEventListener(Event.ENTER_FRAME,this._onDeferredHide);\n"
        "               this.addEventListener(Event.FRAME_CONSTRUCTED,this._onDeferredHide);\n"
        "               this.addEventListener(Event.ENTER_FRAME,this._onDeferredHide);\n"
        "            }\n"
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
        "         if(Game.running)\n"
        "         {\n"
        "            Game.deactivate();\n"
        "         }\n"
        "      }\n"
        "   }\n"
        "}\n"
    )


def _patch_context_menu_manager(source: str) -> str:
    """D1: Replace NotDoppler context menu link with SoulGame Studio credit and Duke Nguyen links."""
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
        '      private static var _creditSoulGame:ContextMenuItem = new ContextMenuItem("Rogue Soul - Developed by SoulGame Studio",false,false);\n'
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


def _patch_soundmax(source: str) -> str:
    """Fix TweenEvent listener leak in _endFade and stop read() from killing newly played audio."""
    old_read = (
        "      public function read(pVolume:Number = 1, pStartTime:int = 0, pLoop:int = 0) : void\n"
        "      {\n"
        "         this._startVolume = pVolume;\n"
        "         this._startTime = pStartTime;\n"
        "         this._nbLoop = pLoop;\n"
        "         this._loopCnt = 0;\n"
        "         this._isPlaying = true;\n"
        "         this._isComplete = false;\n"
        "         this._mixer.volume = this._startVolume;\n"
        "         this._channel = play(this._startTime,0,this._mixer);\n"
        "         if(this._tween)\n"
        "         {\n"
        "            this._tween.stop();\n"
        "            this._endFade();\n"
        "         }"
    )
    new_read = (
        "      public function read(pVolume:Number = 1, pStartTime:int = 0, pLoop:int = 0) : void\n"
        "      {\n"
        "         if(this._tween)\n"
        "         {\n"
        "            this._stopAfterFade = false;\n"
        "            this._tween.stop();\n"
        "            this._endFade();\n"
        "         }\n"
        "         this._startVolume = pVolume;\n"
        "         this._startTime = pStartTime;\n"
        "         this._nbLoop = pLoop;\n"
        "         this._loopCnt = 0;\n"
        "         this._isPlaying = true;\n"
        "         this._isComplete = false;\n"
        "         this._mixer.volume = this._startVolume;\n"
        "         this._channel = play(this._startTime,0,this._mixer);"
    )
    source = _replace_exact(source, old_read, new_read, "sounds.SoundMax.read")

    old_fade = (
        "      public function fade(pDuration:Number, pFromVolume:Number, pToVolume:Number, pStopAfterFade:Boolean = false) : void\n"
        "      {\n"
        "         this._stopAfterFade = pStopAfterFade;"
    )
    new_fade = (
        "      public function fade(pDuration:Number, pFromVolume:Number, pToVolume:Number, pStopAfterFade:Boolean = false) : void\n"
        "      {\n"
        "         if(this._tween)\n"
        "         {\n"
        "            this._tween.stop();\n"
        "            this._tween.removeEventListener(TweenEvent.MOTION_CHANGE,this._applyFade);\n"
        "            this._tween.removeEventListener(TweenEvent.MOTION_FINISH,this._endFade);\n"
        "            this._tween = null;\n"
        "         }\n"
        "         this._stopAfterFade = pStopAfterFade;"
    )
    source = _replace_exact(source, old_fade, new_fade, "sounds.SoundMax.fade")

    old_end_fade = (
        "      private function _endFade(e:Event = null) : void\n"
        "      {\n"
        "         if(this._stopAfterFade)\n"
        "         {\n"
        "            this.stop();\n"
        "         }\n"
        "         this._tween.removeEventListener(Event.ENTER_FRAME,this._applyFade);\n"
        "         this._tween = null;\n"
        "      }"
    )
    new_end_fade = (
        "      private function _endFade(e:Event = null) : void\n"
        "      {\n"
        "         if(this._tween)\n"
        "         {\n"
        "            this._tween.removeEventListener(TweenEvent.MOTION_CHANGE,this._applyFade);\n"
        "            this._tween.removeEventListener(TweenEvent.MOTION_FINISH,this._endFade);\n"
        "            this._tween = null;\n"
        "         }\n"
        "         if(this._stopAfterFade)\n"
        "         {\n"
        "            this._stopAfterFade = false;\n"
        "            this.stop();\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_end_fade, new_end_fade, "sounds.SoundMax._endFade")


# ---------------------------------------------------------------------------
# Layer B & C: Viewport Architecture, Widescreen Expansion & Trainer Hooks
# ---------------------------------------------------------------------------


def _patch_global(source: str) -> str:
    """Add NO_SCALE viewport management, Global.uiRoot container, and trainer flags."""
    old_imports = (
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.Stage;"
    )
    new_imports = (
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.Sprite;\n"
        "   import flash.display.Stage;\n"
        "   import flash.display.StageAlign;\n"
        "   import flash.display.StageScaleMode;"
    )
    source = _replace_exact(source, old_imports, new_imports, "system.Global imports")

    old_fields = (
        "      private static var _stage:Stage;\n"
        "      \n"
        "      private static var _main:DisplayObjectContainer;"
    )
    new_fields = (
        "      public static const BASE_WIDTH:Number = 800;\n"
        "      \n"
        "      public static const BASE_HEIGHT:Number = 600;\n"
        "      \n"
        "      public static const MAX_VIEW_WIDTH:Number = 1600;\n"
        "      \n"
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
        "      public static var scrollTempo:Number = 1;"
    )
    source = _replace_exact(source, old_fields, new_fields, "system.Global fields")

    old_end = (
        "      public static function set main(p:DisplayObjectContainer) : void\n"
        "      {\n"
        "         _main = p;\n"
        "      }\n"
        "   }"
    )
    new_end = (
        "      public static function set main(p:DisplayObjectContainer) : void\n"
        "      {\n"
        "         _main = p;\n"
        "      }\n"
        "      \n"
        "      public static function initViewport() : void\n"
        "      {\n"
        "         if(!_stage)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         _stage.scaleMode = StageScaleMode.NO_SCALE;\n"
        "         _stage.align = StageAlign.TOP_LEFT;\n"
        "         if(!_uiRoot)\n"
        "         {\n"
        "            _uiRoot = new Sprite();\n"
        "         }\n"
        "         if(_uiRoot.parent != _stage)\n"
        "         {\n"
        "            if(_stage.numChildren >= 1)\n"
        "            {\n"
        "               _stage.addChildAt(_uiRoot,1);\n"
        "            }\n"
        "            else\n"
        "            {\n"
        "               _stage.addChild(_uiRoot);\n"
        "            }\n"
        "         }\n"
        "         updateViewport();\n"
        "      }\n"
        "      \n"
        "      public static function updateViewport() : void\n"
        "      {\n"
        "         if(!_stage)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var sw:Number = _stage.stageWidth;\n"
        "         var sh:Number = _stage.stageHeight;\n"
        "         if(sw <= 0 || sh <= 0)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var rawW:Number = BASE_WIDTH;\n"
        "         if(_widescreen && sw / sh > BASE_WIDTH / BASE_HEIGHT)\n"
        "         {\n"
        "            _viewScale = sh / BASE_HEIGHT;\n"
        "            rawW = sw / _viewScale;\n"
        "            _viewWidth = rawW > MAX_VIEW_WIDTH ? MAX_VIEW_WIDTH : rawW;\n"
        "            _viewportX = rawW > MAX_VIEW_WIDTH ? Math.round((sw - _viewWidth * _viewScale) * 0.5) : 0;\n"
        "            _viewportY = 0;\n"
        "            _centerOffsetX = (_viewWidth - BASE_WIDTH) * 0.5;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            _viewWidth = BASE_WIDTH;\n"
        "            _viewScale = Math.min(sw / BASE_WIDTH,sh / BASE_HEIGHT);\n"
        "            _viewportX = Math.round((sw - BASE_WIDTH * _viewScale) * 0.5);\n"
        "            _viewportY = Math.round((sh - BASE_HEIGHT * _viewScale) * 0.5);\n"
        "            _centerOffsetX = 0;\n"
        "         }\n"
        "         var padX:Number = _viewportX / _viewScale + 400;\n"
        "         var padY:Number = _viewportY / _viewScale + 400;\n"
        "         var mainSprite:Sprite = _main as Sprite;\n"
        "         if(_main)\n"
        "         {\n"
        "            _main.scaleX = _viewScale;\n"
        "            _main.scaleY = _viewScale;\n"
        "            _main.x = _viewportX;\n"
        "            _main.y = _viewportY;\n"
        "            if(mainSprite)\n"
        "            {\n"
        "               mainSprite.graphics.clear();\n"
        "               mainSprite.graphics.beginFill(657672,1);\n"
        "               mainSprite.graphics.drawRect(-padX,-padY,_viewWidth + padX * 2,BASE_HEIGHT + padY * 2);\n"
        "               mainSprite.graphics.endFill();\n"
        "            }\n"
        "         }\n"
        "         if(_uiRoot)\n"
        "         {\n"
        "            _uiRoot.scaleX = _viewScale;\n"
        "            _uiRoot.scaleY = _viewScale;\n"
        "            _uiRoot.x = _viewportX;\n"
        "            _uiRoot.y = _viewportY;\n"
        "            _uiRoot.graphics.clear();\n"
        "            if(_viewportY > 0 || _viewportX > 0)\n"
        "            {\n"
        "               _uiRoot.graphics.beginFill(657672,1);\n"
        "               if(_viewportY > 0)\n"
        "               {\n"
        "                  _uiRoot.graphics.drawRect(-padX,-padY,_viewWidth + padX * 2,padY);\n"
        "                  _uiRoot.graphics.drawRect(-padX,BASE_HEIGHT,_viewWidth + padX * 2,padY);\n"
        "               }\n"
        "               if(_viewportX > 0)\n"
        "               {\n"
        "                  _uiRoot.graphics.drawRect(-padX,-padY,padX,BASE_HEIGHT + padY * 2);\n"
        "                  _uiRoot.graphics.drawRect(_viewWidth,-padY,padX,BASE_HEIGHT + padY * 2);\n"
        "               }\n"
        "               _uiRoot.graphics.endFill();\n"
        "            }\n"
        "         }\n"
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
        "   }"
    )
    return _replace_exact(source, old_end, new_end, "system.Global viewport methods")


def _patch_award(source: str) -> str:
    """Expose forceUnlock() on system.Award for deterministic trainer 100% unlock."""
    old_end = (
        "      public function set isNew(p:Boolean) : void\n"
        "      {\n"
        "         this._isNew = p;\n"
        "         this._saveFile.data.isNew = this._isNew;\n"
        "      }\n"
        "   }"
    )
    new_end = (
        "      public function set isNew(p:Boolean) : void\n"
        "      {\n"
        "         this._isNew = p;\n"
        "         this._saveFile.data.isNew = this._isNew;\n"
        "      }\n"
        "      \n"
        "      public function forceUnlock() : void\n"
        "      {\n"
        "         this._current = this._target;\n"
        "         this._done = true;\n"
        "         this._isNew = false;\n"
        "         this._saveFile.data.current = this._current;\n"
        "         this._saveFile.data.done = true;\n"
        "         this._saveFile.data.isNew = false;\n"
        "         Global.stage.removeEventListener(this._event,this._increase);\n"
        "         try\n"
        "         {\n"
        "            this._saveFile.flush();\n"
        "         }\n"
        "         catch(e:Error)\n"
        "         {\n"
        "         }\n"
        "      }\n"
        "   }"
    )
    return _replace_exact(source, old_end, new_end, "system.Award.forceUnlock")


def _patch_textfields(source: str) -> str:
    """Expose the HUD 'fps' label as public static var fpsLabel for dynamic right-anchoring."""
    old_line = '      private static var _static:TextFieldMax = new TextFieldMax(HudManager.texts,595,12,Texts.cleanSmall,"fps");'
    new_line = (
        '      public static var fpsLabel:TextFieldMax = new TextFieldMax(HudManager.texts,595,12,Texts.cleanSmall,"fps");\n'
        "      \n"
        "      private static var _static:TextFieldMax;"
    )
    return _replace_exact(source, old_line, new_line, "src.users.menu.TextFields.fpsLabel")


def _patch_service(source: str) -> str:
    """Protect Global.uiRoot in cleanContainer and stop Service.x()/y() at logical roots."""
    source = _replace_exact(
        source,
        "   import flash.utils.getTimer;",
        "   import flash.utils.getTimer;\n"
        "   import system.Global;",
        "utils.Service imports",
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
        "         if(pDOC == Global.stage && Global.uiRoot && Global.uiRoot.parent == Global.stage && pFromIndex <= 1)\n"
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

    old_find_parent = (
        "      public static function findParent(pChild:DisplayObject, pTargetClass:Class) : DisplayObjectContainer\n"
        "      {\n"
        "         var doc:DisplayObjectContainer = pChild.parent;\n"
        "         while(!(doc is pTargetClass))\n"
        "         {\n"
        "            if(doc.parent == null)\n"
        "            {\n"
        '               trace("No parent of type " + pTargetClass + " has been found for this child : " + pChild);\n'
        "            }\n"
        "            doc = doc.parent;\n"
        "         }\n"
        "         return doc;\n"
        "      }"
    )
    new_find_parent = (
        "      public static function findParent(pChild:DisplayObject, pTargetClass:Class) : DisplayObjectContainer\n"
        "      {\n"
        "         var doc:DisplayObjectContainer = pChild ? pChild.parent : null;\n"
        "         while(doc && !(doc is pTargetClass))\n"
        "         {\n"
        "            doc = doc.parent;\n"
        "         }\n"
        "         return doc;\n"
        "      }"
    )
    source = _replace_exact(source, old_find_parent, new_find_parent, "utils.Service.findParent")

    old_xy = (
        "      public static function x(pDOC:DisplayObjectContainer) : Number\n"
        "      {\n"
        "         var xTemp:Number = pDOC.x;\n"
        "         while(!(pDOC.parent is Stage))\n"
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
        "         while(!(pDOC.parent is Stage))\n"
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
        "         while(pDOC.parent && !(pDOC.parent is Stage) && pDOC.parent != Global.main && pDOC.parent != Global.uiRoot)\n"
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
        "         while(pDOC.parent && !(pDOC.parent is Stage) && pDOC.parent != Global.main && pDOC.parent != Global.uiRoot)\n"
        "         {\n"
        "            yTemp += pDOC.parent.y;\n"
        "            pDOC = pDOC.parent;\n"
        "         }\n"
        "         return yTemp;\n"
        "      }"
    )
    return _replace_exact(source, old_xy, new_xy, "utils.Service.x/y")


def _patch_effects(source: str) -> str:
    """Anchor Global.main shakes around (Global.viewportX, Global.viewportY) scaled by viewScale."""
    source = _replace_exact(
        source,
        "   import flash.display.Sprite;",
        "   import flash.display.Sprite;\n"
        "   import system.Global;",
        "effects.Effects imports",
    )
    old_shake = (
        "      public static function shake(pTarget:DisplayObject, pDuration:Number, pX:Number, pY:Number, pPowerX:Number, pPowerY:Number) : void\n"
        "      {\n"
        "         pTarget.x = pX;\n"
        "         pTarget.y = pY;\n"
        "         if(pPowerX != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDuration,{\n"
        '               "x":pPowerX,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "         if(pPowerY != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDuration,{\n"
        '               "y":pPowerY,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "      }"
    )
    new_shake = (
        "      public static function shake(pTarget:DisplayObject, pDuration:Number, pX:Number, pY:Number, pPowerX:Number, pPowerY:Number) : void\n"
        "      {\n"
        "         var baseX:Number = pX;\n"
        "         var baseY:Number = pY;\n"
        "         var powerX:Number = pPowerX;\n"
        "         var powerY:Number = pPowerY;\n"
        "         if(pTarget == Global.main)\n"
        "         {\n"
        "            baseX = Global.viewportX + pX * Global.viewScale;\n"
        "            baseY = Global.viewportY + pY * Global.viewScale;\n"
        "            powerX = baseX + pPowerX * Global.viewScale;\n"
        "            powerY = baseY + pPowerY * Global.viewScale;\n"
        "         }\n"
        "         pTarget.x = baseX;\n"
        "         pTarget.y = baseY;\n"
        "         if(pPowerX != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDuration,{\n"
        '               "x":powerX,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "         if(pPowerY != 0)\n"
        "         {\n"
        "            TweenMax.from(pTarget,pDuration,{\n"
        '               "y":powerY,\n'
        '               "ease":Elastic.easeOut\n'
        "            });\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_shake, new_shake, "effects.Effects.shake")


def _patch_black_screen(source: str) -> str:
    """Attach BlackScreen to Global.uiRoot and span the full logical widescreen width."""
    old_ctor = (
        "         super();\n"
        "         if(pDelayFrame == 0)\n"
        "         {\n"
        "            Global.stage.addChild(this);\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            TweenMax.delayedCall(pDelayFrame - 1,Global.stage.addChild,[this],true);\n"
        "         }"
    )
    new_ctor = (
        "         super();\n"
        "         x = -20;\n"
        "         y = -20;\n"
        "         width = Global.viewWidth + 40;\n"
        "         height = 640;\n"
        "         if(pDelayFrame == 0)\n"
        "         {\n"
        "            Global.uiRoot.addChild(this);\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            TweenMax.delayedCall(pDelayFrame - 1,Global.uiRoot.addChild,[this],true);\n"
        "         }"
    )
    source = _replace_exact(source, old_ctor, new_ctor, "effects.BlackScreen ctor")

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
        "      private function _manage(e:Event) : void\n"
        "      {\n"
        "         width = Global.viewWidth + 40;\n"
        "         if((alpha == 0 || alpha == 1) && parent)\n"
        "         {\n"
        "            parent.removeChild(this);\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_manage, new_manage, "effects.BlackScreen._manage")


def _patch_flash_screen(source: str) -> str:
    """Route FlashScreen stage attachments to Global.uiRoot and span widescreen width."""
    source = _replace_exact(
        source,
        "   import flash.events.Event;",
        "   import flash.events.Event;\n"
        "   import system.Global;",
        "effects.FlashScreen imports",
    )
    old_ctor = (
        "         super();\n"
        "         pDOC.addChild(this);"
    )
    new_ctor = (
        "         super();\n"
        "         var targetDoc:DisplayObjectContainer = pDOC == Global.stage || pDOC == null ? Global.uiRoot : pDOC;\n"
        "         targetDoc.addChild(this);\n"
        "         x = -20;\n"
        "         y = -20;\n"
        "         width = Global.viewWidth + 40;\n"
        "         height = 640;"
    )
    source = _replace_exact(source, old_ctor, new_ctor, "effects.FlashScreen ctor")

    old_remove = "            parent.removeChild(this);"
    new_remove = (
        "            if(parent)\n"
        "            {\n"
        "               parent.removeChild(this);\n"
        "            }"
    )
    return _replace_exact(source, old_remove, new_remove, "effects.FlashScreen._manage")


def _patch_clouds_generator(source: str) -> str:
    """Spawn clouds past Global.viewWidth and populate initial clouds across full viewport."""
    source = _replace_exact(
        source,
        "   import src.scrollingElements.ScrollingElement;",
        "   import src.scrollingElements.ScrollingElement;\n"
        "   import system.Global;",
        "effects.CloudsGenerator imports",
    )
    source = _replace_exact(
        source,
        "         cloud.x = 800 + cloud.width;",
        "         cloud.x = Global.viewWidth + cloud.width;",
        "effects.CloudsGenerator._create",
    )
    old_first = (
        "         for(var i:int = 0; i < 3; i++)\n"
        "         {\n"
        "            cloud = _create();\n"
        "            cloud.x = 100 + Maths.rand(600);\n"
        "         }"
    )
    new_first = (
        "         var count:int = Math.max(3,Math.ceil(Global.viewWidth / 270));\n"
        "         var span:Number = Math.max(600,Global.viewWidth - 200);\n"
        "         for(var i:int = 0; i < count; i++)\n"
        "         {\n"
        "            cloud = _create();\n"
        "            cloud.x = 100 + Maths.rand(span);\n"
        "         }"
    )
    return _replace_exact(source, old_first, new_first, "effects.CloudsGenerator._createFirstClouds")


def _patch_particle(source: str) -> str:
    """Bound Particle movement to logical Global.viewWidth x BASE_HEIGHT."""
    source = _replace_exact(
        source,
        "            this._xMax = Global.stage.stageWidth + 10;",
        "            this._xMax = Global.viewWidth + 10;",
        "effects.Particle._xMax",
    )
    return _replace_exact(
        source,
        "            this._yMax = Global.stage.stageHeight + 10;",
        "            this._yMax = Global.BASE_HEIGHT + 10;",
        "effects.Particle._yMax",
    )


def _patch_screen(source: str) -> str:
    """Route Screen stage attachments to Global.uiRoot, center non-fullViewport screens, expand menu backgrounds."""
    source = _replace_exact(
        source,
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.events.Event;",
        "   import flash.display.DisplayObject;\n"
        "   import flash.display.DisplayObjectContainer;\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.display.Shape;\n"
        "   import flash.display.SimpleButton;\n"
        "   import flash.events.Event;\n"
        "   import flash.geom.Rectangle;\n"
        "   import flash.text.TextField;\n"
        "   import flash.utils.Dictionary;\n"
        "   import flash.utils.getQualifiedClassName;",
        "interfaces.Screen imports",
    )
    old_fields = "      private var _function:Function;"
    new_fields = (
        "      private var _function:Function;\n"
        "      \n"
        "      private var _baseX:Number = 0;\n"
        "      \n"
        "      private var _isTopLevel:Boolean = false;\n"
        "      \n"
        "      private var _fullViewport:Boolean = false;\n"
        "      \n"
        "      public var expandBackground:Boolean = false;\n"
        "      \n"
        "      public var expandTitleScene:Boolean = false;\n"
        "      \n"
        "      private var _bgMetrics:Dictionary = new Dictionary(true);"
    )
    source = _replace_exact(source, old_fields, new_fields, "interfaces.Screen fields")

    old_show_slide_hide = (
        "      public function show(pContainer:DisplayObjectContainer = null, pX:Number = 0, pY:Number = 0, pHasMask:Boolean = false) : void\n"
        "      {\n"
        "         alpha = 1;\n"
        "         x = pX;\n"
        "         y = pY;\n"
        "         this._hasMask = pHasMask;\n"
        "         this._container = pContainer;\n"
        "         if(this._container == null)\n"
        "         {\n"
        "            this._container = Global.stage;\n"
        "         }\n"
        "         if(this._hasMask)\n"
        "         {\n"
        "            this._screensMask = new ScreensMask();\n"
        "            this._container.addChild(this._screensMask);\n"
        "         }\n"
        "         this._container.addChild(this);\n"
        "         this._visible = true;\n"
        "      }\n"
        "      \n"
        "      public function slide(pFromX:Number, pFromY:Number, pDelayCome:Number = 0, pDelayLeave:Number = 0, pDuration:* = 0.6) : void\n"
        "      {\n"
        "         TweenMax.from(this,pDuration,{\n"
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
        "         }\n"
        "         if(pDelayCome > 0 && this._hasMask)\n"
        "         {\n"
        "            this._screensMask.visible = false;\n"
        "            TweenMax.delayedCall(pDelayCome,this._showMask);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _showMask() : void\n"
        "      {\n"
        "         this._screensMask.visible = true;\n"
        "      }\n"
        "      \n"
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
    new_show_slide_hide = (
        "      public static function expandContainerBackgrounds(container:DisplayObjectContainer, metrics:Dictionary, baseX:Number = 0) : void\n"
        "      {\n"
        "         if(!container || !metrics)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var wide:Boolean = Global.widescreen && Global.viewWidth > 800;\n"
        "         var targetLeft:Number = -baseX - Global.centerOffsetX - 40;\n"
        "         var targetWidth:Number = Global.viewWidth + 80;\n"
        "         var i:int = 0;\n"
        "         var child:DisplayObject = null;\n"
        "         var saved:Object = null;\n"
        "         var b:Rectangle = null;\n"
        "         var ratio:Number = 1;\n"
        "         for(i = 0; i < container.numChildren; i++)\n"
        "         {\n"
        "            child = container.getChildAt(i);\n"
        "            if(!child || child is ButtonMax || child is SimpleButton || child is TextField || child is TextFieldMax || child is TextFieldComp || child is TooltipComp || child is KeyInputComp || child is Screen || getQualifiedClassName(child) == \"notDopplerLogoLink\")\n"
        "            {\n"
        "               continue;\n"
        "            }\n"
        "            saved = metrics[child];\n"
        "            if(!saved)\n"
        "            {\n"
        "               b = child.getBounds(container);\n"
        "               if(!b || b.width <= 0 || b.height <= 0)\n"
        "               {\n"
        "                  continue;\n"
        "               }\n"
        "               saved = {\n"
        '                  "x":child.x,\n'
        '                  "scaleX":child.scaleX,\n'
        '                  "bLeft":b.left,\n'
        '                  "bWidth":b.width,\n'
        '                  "bHeight":b.height\n'
        "               };\n"
        "               metrics[child] = saved;\n"
        "            }\n"
        "            if(saved.bWidth >= 740 && (saved.bHeight >= 520 || saved.bHeight <= 140))\n"
        "            {\n"
        "               if(wide)\n"
        "               {\n"
        "                  ratio = targetWidth / saved.bWidth;\n"
        "                  child.scaleX = saved.scaleX * ratio;\n"
        "                  child.x = targetLeft + (saved.x - saved.bLeft) * ratio;\n"
        "               }\n"
        "               else\n"
        "               {\n"
        "                  child.scaleX = saved.scaleX;\n"
        "                  child.x = saved.x;\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public static function expandTitleAnime(titleAnime:DisplayObjectContainer, metrics:Dictionary) : void\n"
        "      {\n"
        "         if(!titleAnime || !metrics)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var wide:Boolean = Global.widescreen && Global.viewWidth > 800;\n"
        "         var targetLeftWorld:Number = -Global.centerOffsetX - 40;\n"
        "         var targetWidth:Number = Global.viewWidth + 80;\n"
        "         var i:int = 0;\n"
        "         var j:int = 0;\n"
        "         var child:DisplayObject = null;\n"
        "         var mc:MovieClip = null;\n"
        "         var cls:String = null;\n"
        "         var inner:DisplayObject = null;\n"
        "         var b:Rectangle = null;\n"
        "         var saved:Object = null;\n"
        "         var localTargetLeft:Number = 0;\n"
        "         var ratio:Number = 1;\n"
        "         for(i = 0; i < titleAnime.numChildren; i++)\n"
        "         {\n"
        "            child = titleAnime.getChildAt(i);\n"
        "            mc = child as MovieClip;\n"
        "            if(!mc || mc.totalFrames != 1)\n"
        "            {\n"
        "               continue;\n"
        "            }\n"
        "            cls = getQualifiedClassName(mc);\n"
        '            if(cls == "yellow" || cls == "sky")\n'
        "            {\n"
        "               saved = metrics[mc];\n"
        "               if(!saved)\n"
        "               {\n"
        "                  b = mc.getBounds(titleAnime);\n"
        "                  if(!b || b.width <= 0)\n"
        "                  {\n"
        "                     continue;\n"
        "                  }\n"
        "                  saved = {\n"
        '                     "x":mc.x,\n'
        '                     "scaleX":mc.scaleX,\n'
        '                     "bLeft":b.left,\n'
        '                     "bWidth":b.width\n'
        "                  };\n"
        "                  metrics[mc] = saved;\n"
        "               }\n"
        "               if(wide)\n"
        "               {\n"
        "                  ratio = targetWidth / saved.bWidth;\n"
        "                  mc.scaleX = saved.scaleX * ratio;\n"
        "                  mc.x = targetLeftWorld + (saved.x - saved.bLeft) * ratio;\n"
        "               }\n"
        "               else\n"
        "               {\n"
        "                  mc.scaleX = saved.scaleX;\n"
        "                  mc.x = saved.x;\n"
        "               }\n"
        "            }\n"
        '            else if(cls == "wallTitle")\n'
        "            {\n"
        "               localTargetLeft = targetLeftWorld - 417.7;\n"
        "               ratio = targetWidth / 878.55;\n"
        "               for(j = 0; j < mc.numChildren; j++)\n"
        "               {\n"
        "                  inner = mc.getChildAt(j);\n"
        "                  if(!inner)\n"
        "                  {\n"
        "                     continue;\n"
        "                  }\n"
        "                  saved = metrics[inner];\n"
        "                  if(!saved)\n"
        "                  {\n"
        "                     saved = {\n"
        '                        "x":inner.x,\n'
        '                        "scaleX":inner.scaleX\n'
        "                     };\n"
        "                     metrics[inner] = saved;\n"
        "                  }\n"
        "                  if(wide)\n"
        "                  {\n"
        "                     inner.scaleX = saved.scaleX * ratio;\n"
        "                     inner.x = localTargetLeft + (saved.x + 439.75) * ratio;\n"
        "                  }\n"
        "                  else\n"
        "                  {\n"
        "                     inner.scaleX = saved.scaleX;\n"
        "                     inner.x = saved.x;\n"
        "                  }\n"
        "               }\n"
        "            }\n"
        "            else if(mc.numChildren == 1)\n"
        "            {\n"
        "               inner = mc.getChildAt(0);\n"
        "               if(inner is Shape)\n"
        "               {\n"
        "                  saved = metrics[inner];\n"
        "                  if(!saved)\n"
        "                  {\n"
        "                     b = inner.getBounds(mc);\n"
        "                     if(!b || b.width < 850 || b.height < 500)\n"
        "                     {\n"
        "                        continue;\n"
        "                     }\n"
        "                     if(b.width > 1000)\n"
        "                     {\n"
        "                        saved = {\n"
        '                           "x":inner.x,\n'
        '                           "scaleX":inner.scaleX,\n'
        '                           "visLeft":-389,\n'
        '                           "visWidth":862,\n'
        '                           "restX":358.3\n'
        "                        };\n"
        "                     }\n"
        "                     else\n"
        "                     {\n"
        "                        saved = {\n"
        '                           "x":inner.x,\n'
        '                           "scaleX":inner.scaleX,\n'
        '                           "visLeft":-383,\n'
        '                           "visWidth":877,\n'
        '                           "restX":339.9\n'
        "                        };\n"
        "                     }\n"
        "                     metrics[inner] = saved;\n"
        "                  }\n"
        "                  if(wide)\n"
        "                  {\n"
        "                     localTargetLeft = targetLeftWorld - saved.restX;\n"
        "                     ratio = targetWidth / saved.visWidth;\n"
        "                     inner.scaleX = saved.scaleX * ratio;\n"
        "                     inner.x = localTargetLeft + (saved.x - saved.visLeft) * ratio;\n"
        "                  }\n"
        "                  else\n"
        "                  {\n"
        "                     inner.scaleX = saved.scaleX;\n"
        "                     inner.x = saved.x;\n"
        "                  }\n"
        "               }\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public static function updateViewportLayout() : void\n"
        "      {\n"
        "         if(!Global.uiRoot)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var i:int = 0;\n"
        "         var child:DisplayObject = null;\n"
        "         var scr:Screen = null;\n"
        "         for(i = 0; i < Global.uiRoot.numChildren; i++)\n"
        "         {\n"
        "            child = Global.uiRoot.getChildAt(i);\n"
        "            scr = child as Screen;\n"
        "            if(scr)\n"
        "            {\n"
        "               scr.refreshViewportLayout();\n"
        "            }\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _applyBackgroundExpansion() : void\n"
        "      {\n"
        "         if(this.expandTitleScene && numChildren > 0)\n"
        "         {\n"
        "            expandTitleAnime(getChildAt(0) as DisplayObjectContainer,this._bgMetrics);\n"
        "         }\n"
        "         else if(this.expandBackground)\n"
        "         {\n"
        "            expandContainerBackgrounds(this,this._bgMetrics,this._baseX);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _onTitleEnterFrame(e:Event) : void\n"
        "      {\n"
        "         this.removeEventListener(Event.ENTER_FRAME,this._onTitleEnterFrame);\n"
        "         this._applyBackgroundExpansion();\n"
        "      }\n"
        "      \n"
        "      public function refreshViewportLayout() : void\n"
        "      {\n"
        "         if(this._isTopLevel && !this._fullViewport)\n"
        "         {\n"
        "            x = this._baseX + Global.centerOffsetX;\n"
        "         }\n"
        "         if(this._screensMask)\n"
        "         {\n"
        "            this._screensMask.x = -20;\n"
        "            this._screensMask.y = -20;\n"
        "            this._screensMask.width = Global.viewWidth + 40;\n"
        "            this._screensMask.height = 640;\n"
        "         }\n"
        "         this._applyBackgroundExpansion();\n"
        "      }\n"
        "      \n"
        "      public function show(pContainer:DisplayObjectContainer = null, pX:Number = 0, pY:Number = 0, pHasMask:Boolean = false) : void\n"
        "      {\n"
        "         alpha = 1;\n"
        "         this._baseX = pX;\n"
        "         this._hasMask = pHasMask;\n"
        "         if(pContainer == null || pContainer == Global.stage || pContainer == Global.uiRoot)\n"
        "         {\n"
        "            this._container = Global.uiRoot;\n"
        "            this._isTopLevel = true;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            this._container = pContainer;\n"
        "            this._isTopLevel = false;\n"
        "         }\n"
        "         x = this._isTopLevel && !this._fullViewport ? pX + Global.centerOffsetX : pX;\n"
        "         y = pY;\n"
        "         if(this._screensMask && this._screensMask.parent)\n"
        "         {\n"
        "            this._screensMask.parent.removeChild(this._screensMask);\n"
        "         }\n"
        "         if(this._hasMask)\n"
        "         {\n"
        "            this._screensMask = new ScreensMask();\n"
        "            this._screensMask.x = -20;\n"
        "            this._screensMask.y = -20;\n"
        "            this._screensMask.width = Global.viewWidth + 40;\n"
        "            this._screensMask.height = 640;\n"
        "            this._container.addChild(this._screensMask);\n"
        "         }\n"
        "         this._container.addChild(this);\n"
        "         this._visible = true;\n"
        "         this._applyBackgroundExpansion();\n"
        "         if(this.expandTitleScene)\n"
        "         {\n"
        "            this.addEventListener(Event.ENTER_FRAME,this._onTitleEnterFrame);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public function slide(pFromX:Number, pFromY:Number, pDelayCome:Number = 0, pDelayLeave:Number = 0, pDuration:* = 0.6) : void\n"
        "      {\n"
        "         var offsetX:Number = this._isTopLevel && !this._fullViewport ? Global.centerOffsetX : 0;\n"
        "         TweenMax.from(this,pDuration,{\n"
        '            "x":pFromX + offsetX,\n'
        '            "y":pFromY,\n'
        '            "ease":Strong.easeOut,\n'
        '            "delay":pDelayCome,\n'
        '            "overwrite":5\n'
        "         });\n"
        "         if(pDelayLeave > 0)\n"
        "         {\n"
        "            TweenMax.to(this,0.8,{\n"
        '               "x":pFromX + offsetX,\n'
        '               "y":pFromY,\n'
        '               "ease":Strong.easeIn,\n'
        '               "delay":pDelayLeave,\n'
        '               "onComplete":this.hide,\n'
        '               "overwrite":5\n'
        "            });\n"
        "         }\n"
        "         if(pDelayCome > 0 && this._hasMask)\n"
        "         {\n"
        "            this._screensMask.visible = false;\n"
        "            TweenMax.delayedCall(pDelayCome,this._showMask);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _showMask() : void\n"
        "      {\n"
        "         if(this._screensMask)\n"
        "         {\n"
        "            this._screensMask.visible = true;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      public function hide(e:Event = null) : void\n"
        "      {\n"
        "         this.removeEventListener(Event.ENTER_FRAME,this._onTitleEnterFrame);\n"
        "         if(this._visible)\n"
        "         {\n"
        "            if(this.parent == this._container)\n"
        "            {\n"
        "               this._container.removeChild(this);\n"
        "            }\n"
        "            if(this._function != null)\n"
        "            {\n"
        "               this._function();\n"
        "            }\n"
        "            if(this._hasMask && this._screensMask && this._screensMask.parent)\n"
        "            {\n"
        "               this._screensMask.parent.removeChild(this._screensMask);\n"
        "            }\n"
        "         }\n"
        "         this.dispatchEvent(new Event(InterfaceEvent.SCREEN_HIDE));\n"
        "      }"
    )
    source = _replace_exact(source, old_show_slide_hide, new_show_slide_hide, "interfaces.Screen show/slide/hide")

    old_remove = (
        "      private function _remove(e:Event) : void\n"
        "      {\n"
        "         this._visible = false;\n"
        "      }"
    )
    new_remove = (
        "      private function _remove(e:Event) : void\n"
        "      {\n"
        "         this.removeEventListener(Event.ENTER_FRAME,this._onTitleEnterFrame);\n"
        "         this._visible = false;\n"
        "      }"
    )
    source = _replace_exact(source, old_remove, new_remove, "interfaces.Screen._remove")

    old_tail = (
        "      public function set functionHide(p:Function) : void\n"
        "      {\n"
        "         this._function = p;\n"
        "      }\n"
        "   }"
    )
    new_tail = (
        "      public function set functionHide(p:Function) : void\n"
        "      {\n"
        "         this._function = p;\n"
        "      }\n"
        "      \n"
        "      public function get fullViewport() : Boolean\n"
        "      {\n"
        "         return this._fullViewport;\n"
        "      }\n"
        "      \n"
        "      public function set fullViewport(p:Boolean) : void\n"
        "      {\n"
        "         this._fullViewport = p;\n"
        "      }\n"
        "   }"
    )
    return _replace_exact(source, old_tail, new_tail, "interfaces.Screen fullViewport")


def _patch_tooltip(source: str) -> str:
    """Attach Tooltip container to Global.uiRoot and flip using logical Global.viewWidth."""
    source = _replace_exact(
        source,
        "         Global.stage.addChild(_container);",
        "         Global.uiRoot.addChild(_container);",
        "interfaces.Tooltip.appear",
    )
    old_follow = (
        "      private function _followMouse(e:Event) : void\n"
        "      {\n"
        "         x = parent.mouseX;\n"
        "         y = parent.mouseY;\n"
        "         if(Global.stage.mouseX > 500)\n"
        "         {\n"
        "            this._box.x = -this._box.width - this._xMargin;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            this._box.x = this._xMargin;\n"
        "         }\n"
        "         if(Global.stage.mouseY > 520)\n"
        "         {\n"
        "            this._box.y = -this._box.height - this._yMargin;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            this._box.y = this._yMargin;\n"
        "         }\n"
        "      }"
    )
    new_follow = (
        "      private function _followMouse(e:Event) : void\n"
        "      {\n"
        "         if(!parent)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         x = parent.mouseX;\n"
        "         y = parent.mouseY;\n"
        "         if(x > Global.viewWidth - 300)\n"
        "         {\n"
        "            this._box.x = -this._box.width - this._xMargin;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            this._box.x = this._xMargin;\n"
        "         }\n"
        "         if(y > 520)\n"
        "         {\n"
        "            this._box.y = -this._box.height - this._yMargin;\n"
        "         }\n"
        "         else\n"
        "         {\n"
        "            this._box.y = this._yMargin;\n"
        "         }\n"
        "      }"
    )
    return _replace_exact(source, old_follow, new_follow, "interfaces.Tooltip._followMouse")


def _patch_background(source: str) -> str:
    """Dynamically tile non-overlapping clones across Global.viewWidth + 100 and wrap by _loopWidth."""
    old_all = (
        "package src.scrollingElements\n"
        "{\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.events.Event;\n"
        "   \n"
        "   public class Background extends ScrollingElement\n"
        "   {\n"
        "      \n"
        "      public function Background(pGraphic:MovieClip, pScrollingCoef:Number)\n"
        "      {\n"
        "         super();\n"
        "         _scrollingCoef = pScrollingCoef;\n"
        "         this.addChild(pGraphic);\n"
        "      }\n"
        "      \n"
        "      override protected function _manageRemoval(e:Event) : void\n"
        "      {\n"
        "         if(x < -width / 2)\n"
        "         {\n"
        "            x = 0;\n"
        "         }\n"
        "         if(x > 0)\n"
        "         {\n"
        "            x = -width / 2;\n"
        "         }\n"
        "      }\n"
        "   }\n"
        "}"
    )
    new_all = (
        "package src.scrollingElements\n"
        "{\n"
        "   import flash.display.MovieClip;\n"
        "   import flash.events.Event;\n"
        "   import flash.utils.getDefinitionByName;\n"
        "   import flash.utils.getQualifiedClassName;\n"
        "   import system.Global;\n"
        "   \n"
        "   public class Background extends ScrollingElement\n"
        "   {\n"
        "      \n"
        "      private var _graphicClass:Class;\n"
        "      \n"
        "      private var _graphicWidth:Number = 0;\n"
        "      \n"
        "      private var _loopWidth:Number = 0;\n"
        "      \n"
        "      private var _tileCount:int = 1;\n"
        "      \n"
        "      private var _baseY:Number = 0;\n"
        "      \n"
        "      public function Background(pGraphic:MovieClip, pScrollingCoef:Number)\n"
        "      {\n"
        "         super();\n"
        "         _scrollingCoef = pScrollingCoef;\n"
        "         this.addChild(pGraphic);\n"
        "         this._baseY = pGraphic.y;\n"
        "         this._graphicWidth = pGraphic.width;\n"
        "         this._loopWidth = this._graphicWidth * 0.5;\n"
        "         this._tileCount = 1;\n"
        "         try\n"
        "         {\n"
        "            this._graphicClass = getDefinitionByName(getQualifiedClassName(pGraphic)) as Class;\n"
        "         }\n"
        "         catch(e:Error)\n"
        "         {\n"
        "            this._graphicClass = null;\n"
        "         }\n"
        "         this.updateLayout();\n"
        "      }\n"
        "      \n"
        "      public function updateLayout() : void\n"
        "      {\n"
        "         if(this._graphicClass == null || this._graphicWidth <= 1)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         var neededSpan:Number = this._loopWidth + Global.viewWidth + 100;\n"
        "         var clone:MovieClip = null;\n"
        "         while(this._tileCount * this._graphicWidth < neededSpan)\n"
        "         {\n"
        "            clone = new this._graphicClass() as MovieClip;\n"
        "            clone.x = this._tileCount * this._graphicWidth;\n"
        "            clone.y = this._baseY;\n"
        "            this.addChild(clone);\n"
        "            ++this._tileCount;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      override protected function _manageRemoval(e:Event) : void\n"
        "      {\n"
        "         if(this._loopWidth <= 1)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         while(x <= -this._loopWidth)\n"
        "         {\n"
        "            x += this._loopWidth;\n"
        "         }\n"
        "         while(x > 0)\n"
        "         {\n"
        "            x -= this._loopWidth;\n"
        "         }\n"
        "      }\n"
        "   }\n"
        "}"
    )
    return _replace_exact(source, old_all, new_all, "src.scrollingElements.Background")


def _patch_sequence(source: str) -> str:
    """Spawn sequences at Global.viewWidth and dispatch completion relative to Global.viewWidth."""
    source = _replace_exact(
        source,
        "         x = 800;",
        "         x = Global.viewWidth;",
        "src.scrollingElements.Sequence ctor x",
    )
    return _replace_exact(
        source,
        "         if(x < 800 - width)",
        "         if(x < Global.viewWidth - width)",
        "src.scrollingElements.Sequence._manageEnd",
    )


def _patch_dive_point(source: str) -> str:
    """Resolve seqDive, seqZone, and HayDive by type instead of brittle child indices 0/1."""
    old_lookup = (
        "            seqDive = Game.sequences.getChildAt(0) as Sequence;\n"
        "            seqZone = Game.sequences.getChildAt(1) as Sequence;\n"
        "            hay = Service.findChild(Game.foreground,HayDive) as HayDive;"
    )
    new_lookup = (
        "            seqDive = Service.findParent(this,Sequence) as Sequence;\n"
        "            seqZone = Service.findChild(Game.sequences,SeqZone) as Sequence;\n"
        "            hay = Service.findChild(Game.foreground,HayDive) as HayDive;\n"
        "            if(!seqDive || !seqZone || !hay)\n"
        "            {\n"
        "               return;\n"
        "            }"
    )
    source = _replace_exact(source, old_lookup, new_lookup, "src.scrollingElements.DivePoint._manageDive")

    old_step = (
        "         var hay:HayDive = Game.foreground.getChildAt(0) as HayDive;\n"
        "         hay.play();"
    )
    new_step = (
        "         var hay:HayDive = Service.findChild(Game.foreground,HayDive) as HayDive;\n"
        "         if(hay)\n"
        "         {\n"
        "            hay.play();\n"
        "         }"
    )
    return _replace_exact(source, old_step, new_step, "src.scrollingElements.DivePoint._step")


def _patch_item(source: str) -> str:
    """Attach collected items flying to the HUD onto Global.uiRoot instead of raw Stage."""
    return _replace_exact(
        source,
        "         Global.stage.addChild(this);",
        "         Global.uiRoot.addChild(this);",
        "src.scrollingElements.Item.getItem",
    )


def _patch_mario_flag(source: str) -> str:
    """Attach MarioFlag banner to Global.main so coordinates stay in logical world space."""
    return _replace_exact(
        source,
        "            Global.stage.addChild(_flag);",
        "            Global.main.addChild(_flag);",
        "src.scrollingElements.MarioFlag._manageCollision",
    )


def _patch_rope(source: str) -> str:
    """Convert Rogue's hang point via Global.main.localToGlobal before shape hitTestPoint."""
    source = _replace_exact(
        source,
        "   import flash.events.Event;",
        "   import flash.events.Event;\n"
        "   import flash.geom.Point;\n"
        "   import system.Global;",
        "src.interactiveBoxes.Rope imports",
    )
    old_fn = (
        "         var rogue:Rogue = Game.rogue;\n"
        "         var pointX:Number = rogue.x;\n"
        "         var pointY:Number = rogue.y - Rogue.HANG_POINT_Y;\n"
        "         if(!Keys.downHold && !rogue.hasLeftRope && !rogue.onGround && !rogue.onRope && rogue.speedY > 0 && this.hitTestPoint(pointX,pointY,true))"
    )
    new_fn = (
        "         var rogue:Rogue = Game.rogue;\n"
        "         var stagePt:Point = Global.main.localToGlobal(new Point(rogue.x,rogue.y - Rogue.HANG_POINT_Y));\n"
        "         if(!Keys.downHold && !rogue.hasLeftRope && !rogue.onGround && !rogue.onRope && rogue.speedY > 0 && this.hitTestPoint(stagePt.x,stagePt.y,true))"
    )
    return _replace_exact(source, old_fn, new_fn, "src.interactiveBoxes.Rope._manageCollision")


def _patch_hole(source: str) -> str:
    """Keep solid floor intact over pits when Global.godMode is active."""
    source = _replace_exact(
        source,
        "   import utils.Service;",
        "   import system.Global;\n"
        "   import utils.Service;",
        "src.interactiveBoxes.Hole imports",
    )
    return _replace_exact(
        source,
        "            Game.floor.y += 400;",
        "            if(!Global.godMode)\n"
        "            {\n"
        "               Game.floor.y += 400;\n"
        "            }",
        "src.interactiveBoxes.Hole._manageCollision",
    )


def _patch_scrolling_manager(source: str) -> str:
    """Apply Global.scrollTempo multiplier to non-traveling scrollingSpeed."""
    old_getter = (
        "      public static function get scrollingSpeed() : Number\n"
        "      {\n"
        "         return _scrollingSpeed + _boostValue;\n"
        "      }"
    )
    new_getter = (
        "      public static function get scrollingSpeed() : Number\n"
        "      {\n"
        "         var spd:Number = _scrollingSpeed + _boostValue;\n"
        "         if(_traveling)\n"
        "         {\n"
        "            return spd;\n"
        "         }\n"
        "         return spd * Global.scrollTempo;\n"
        "      }"
    )
    return _replace_exact(source, old_getter, new_getter, "src.system.ScrollingManager.scrollingSpeed")


def _patch_sequence_manager(source: str) -> str:
    """Spawn SeqZone relative to Global.viewWidth + 1300."""
    return _replace_exact(
        source,
        "            seqZone.x = 2100;",
        "            seqZone.x = Global.viewWidth + 1300;",
        "src.system.SequenceManager._createSequence",
    )


def _patch_npc_generator(source: str) -> str:
    """Spawn background NPCs past Global.viewWidth + 100."""
    source = _replace_exact(
        source,
        "   import src.scrollingElements.ScrollingElement;",
        "   import src.scrollingElements.ScrollingElement;\n"
        "   import system.Global;",
        "src.system.NpcGenerator imports",
    )
    return _replace_exact(
        source,
        "               npc.x = 900 + i * 30 + poseX;",
        "               npc.x = Global.viewWidth + 100 + i * 30 + poseX;",
        "src.system.NpcGenerator._create",
    )


def _patch_score_manager(source: str) -> str:
    """Anchor ScoreManager floating score popups to Global.viewWidth - 168 and combo to center."""
    source = _replace_exact(
        source,
        '               infoBox = new InfoBox("+ " + pScore,HudManager.infoBoxes,632,coordY,36,size,Texts.infoBox,TextFields.filterWhite);',
        '               infoBox = new InfoBox("+ " + pScore,HudManager.infoBoxes,Global.viewWidth - 168,coordY,36,size,Texts.infoBox,TextFields.filterWhite);',
        "src.system.ScoreManager.increaseScore",
    )
    return _replace_exact(
        source,
        '            comboBox = new InfoBox("Combo x" + (_combo + 1) + " !",HudManager.comboBoxes,400,200,COMBO_DELAY,size,Texts.comboBox,TextFields.filterBrownLarge);',
        '            comboBox = new InfoBox("Combo x" + (_combo + 1) + " !",HudManager.comboBoxes,Global.viewWidth * 0.5,200,COMBO_DELAY,size,Texts.comboBox,TextFields.filterBrownLarge);',
        "src.system.ScoreManager._manageKills",
    )


def _patch_stats_manager(source: str) -> str:
    """Attach earned medals & medal tooltips to Global.uiRoot shifted by Global.centerOffsetX."""
    old_fields = "      private static var _tipReward:TooltipComp = new TooltipComp();"
    new_fields = (
        "      private static var _tipReward:TooltipComp = new TooltipComp();\n"
        "      \n"
        "      private static var _lastDistMedal:MovieClip;\n"
        "      \n"
        "      private static var _lastRewardMedal:MovieClip;\n"
        "      \n"
        "      private static var _lastChallengeMedal:MovieClip;"
    )
    source = _replace_exact(source, old_fields, new_fields, "src.system.StatsManager fields")

    old_store_gen = (
        '         if(_checkMedal("Distance",ScrollingManager.distance))\n'
        "         {\n"
        '            _displayNewMedal("medalDistance","Distance",Global.stage,190,350);\n'
        '            _tipDistance.id = "tipmedalDistance" + _general.get("medalDistance");\n'
        "            Global.stage.addChild(_tipDistance);\n"
        "         }\n"
        '         if(_checkMedal("Reward",ScoreManager.score))\n'
        "         {\n"
        '            _displayNewMedal("medalReward","Reward",Global.stage,90,360);\n'
        '            _tipReward.id = "tipmedalReward" + _general.get("medalReward");\n'
        "            Global.stage.addChild(_tipReward);\n"
        "         }"
    )
    new_store_gen = (
        '         if(_checkMedal("Distance",ScrollingManager.distance))\n'
        "         {\n"
        '            _displayNewMedal("medalDistance","Distance",Global.uiRoot,190 + Global.centerOffsetX,350);\n'
        '            _tipDistance.id = "tipmedalDistance" + _general.get("medalDistance");\n'
        "            _tipDistance.x = 190 + Global.centerOffsetX;\n"
        "            Global.uiRoot.addChild(_tipDistance);\n"
        "         }\n"
        '         if(_checkMedal("Reward",ScoreManager.score))\n'
        "         {\n"
        '            _displayNewMedal("medalReward","Reward",Global.uiRoot,90 + Global.centerOffsetX,360);\n'
        '            _tipReward.id = "tipmedalReward" + _general.get("medalReward");\n'
        "            _tipReward.x = 90 + Global.centerOffsetX;\n"
        "            Global.uiRoot.addChild(_tipReward);\n"
        "         }"
    )
    source = _replace_exact(source, old_store_gen, new_store_gen, "src.system.StatsManager.storeGeneral")

    source = _replace_exact(
        source,
        '            _displayNewMedal("medalChallenge",Challenge.current,Global.stage,250,412);',
        '            _displayNewMedal("medalChallenge",Challenge.current,Global.uiRoot,250 + Global.centerOffsetX,412);',
        "src.system.StatsManager.storeChallenge",
    )

    old_display = (
        "      private static function _displayNewMedal(pType:String, pIndex:String, pContainer:DisplayObjectContainer, pX:Number, pY:Number) : *\n"
        "      {\n"
        '         var medal:MovieClip = MEDALS[pType][_general.get("medal" + pIndex)];'
    )
    new_display = (
        "      public static function updateLayout() : void\n"
        "      {\n"
        "         if(_tipDistance && _tipDistance.parent)\n"
        "         {\n"
        "            _tipDistance.x = 190 + Global.centerOffsetX;\n"
        "         }\n"
        "         if(_tipReward && _tipReward.parent)\n"
        "         {\n"
        "            _tipReward.x = 90 + Global.centerOffsetX;\n"
        "         }\n"
        "         if(_lastDistMedal && _lastDistMedal.parent)\n"
        "         {\n"
        "            _lastDistMedal.x = 190 + Global.centerOffsetX;\n"
        "         }\n"
        "         if(_lastRewardMedal && _lastRewardMedal.parent)\n"
        "         {\n"
        "            _lastRewardMedal.x = 90 + Global.centerOffsetX;\n"
        "         }\n"
        "         if(_lastChallengeMedal && _lastChallengeMedal.parent)\n"
        "         {\n"
        "            _lastChallengeMedal.x = 250 + Global.centerOffsetX;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _displayNewMedal(pType:String, pIndex:String, pContainer:DisplayObjectContainer, pX:Number, pY:Number) : *\n"
        "      {\n"
        '         var medal:MovieClip = MEDALS[pType][_general.get("medal" + pIndex)];\n'
        '         if(pType == "medalDistance")\n'
        "         {\n"
        "            _lastDistMedal = medal;\n"
        "         }\n"
        '         else if(pType == "medalReward")\n'
        "         {\n"
        "            _lastRewardMedal = medal;\n"
        "         }\n"
        '         else if(pType == "medalChallenge")\n'
        "         {\n"
        "            _lastChallengeMedal = medal;\n"
        "         }"
    )
    return _replace_exact(source, old_display, new_display, "src.system.StatsManager._displayNewMedal")


def _patch_tutorial(source: str) -> str:
    """Attach Tutorial _menuBox to Global.uiRoot centered via Global.centerOffsetX."""
    source = _replace_exact(
        source,
        "         Global.stage.addChild(_menuBox);",
        "         Global.uiRoot.addChild(_menuBox);",
        "src.system.Tutorial._initialization addChild",
    )
    source = _replace_exact(
        source,
        "         _menuBox.x = 400;",
        "         _menuBox.x = 400 + Global.centerOffsetX;",
        "src.system.Tutorial._initialization x",
    )
    old_set_box = (
        "      private static function _setMenuBox(pX:Number, pY:Number, pWidth:Number, pHeight:Number) : void\n"
        "      {\n"
        "         _menuBox.height = 30;\n"
        "         _menuBox.visible = true;\n"
        "         TweenMax.to(_menuBox,1.2,{\n"
        '            "x":pX,\n'
        '            "y":pY,\n'
        '            "width":pWidth,\n'
        '            "height":pHeight,\n'
        '            "ease":Elastic.easeOut\n'
        "         });\n"
        "      }"
    )
    new_set_box = (
        "      public static function updateLayout() : void\n"
        "      {\n"
        "         if(_menuBox && _menuBox.parent)\n"
        "         {\n"
        "            _menuBox.x = 400 + Global.centerOffsetX;\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private static function _setMenuBox(pX:Number, pY:Number, pWidth:Number, pHeight:Number) : void\n"
        "      {\n"
        "         _menuBox.height = 30;\n"
        "         _menuBox.visible = true;\n"
        "         TweenMax.to(_menuBox,1.2,{\n"
        '            "x":pX + Global.centerOffsetX,\n'
        '            "y":pY,\n'
        '            "width":pWidth,\n'
        '            "height":pHeight,\n'
        '            "ease":Elastic.easeOut\n'
        "         });\n"
        "      }"
    )
    return _replace_exact(source, old_set_box, new_set_box, "src.system.Tutorial._setMenuBox")


def _patch_hud_manager(source: str) -> str:
    """Right-anchor HUD widgets dynamically to Global.viewWidth and expose updateLayout()."""
    source = _replace_exact(
        source,
        "         _hudRight.x = 800;",
        "         updateLayout();",
        "src.users.hud.HudManager.start",
    )
    old_cfg = (
        "      public static function configure(pParachute:int, pDoubleJump:int, pDagger:int) : void"
    )
    new_cfg = (
        "      public static function updateLayout() : void\n"
        "      {\n"
        "         _hudRight.x = Global.viewWidth;\n"
        "         _soulonIcon.x = Global.viewWidth - 30;\n"
        "         TextFields.distanceCnt.x = Global.viewWidth - 44;\n"
        "         TextFields.scoreCnt.x = Global.viewWidth - 45;\n"
        "         TextFields.fpsCnt.x = Global.viewWidth - 223;\n"
        "         TextFields.fpsLabel.x = Global.viewWidth - 205;\n"
        "      }\n"
        "      \n"
        "      public static function configure(pParachute:int, pDoubleJump:int, pDagger:int) : void"
    )
    return _replace_exact(source, old_cfg, new_cfg, "src.users.hud.HudManager.updateLayout")


def _patch_rogue(source: str) -> str:
    """Apply widescreen movement clamp, localToGlobal rope test, and Layer C trainer cheats."""
    source = _replace_exact(
        source,
        "   import flash.events.*;",
        "   import flash.events.*;\n"
        "   import flash.geom.Point;",
        "src.characters.Rogue imports",
    )
    source = _replace_exact(
        source,
        "            if(Keys.rightHold && x < 730)",
        "            if(Keys.rightHold && x < Global.viewWidth - 70)",
        "src.characters.Rogue right clamp",
    )
    old_para = (
        '            if(HudManager.nbParachut > 0 && _playAnimation("startGlide",true,this._backToGlide))\n'
        "            {\n"
        "               _speedY = 0;\n"
        "               this._jumpY = Physics.GROUND_Y;\n"
        "               --HudManager.nbParachut;\n"
        "               Sounds.parachutOpen.read(0.85);\n"
        "            }"
    )
    new_para = (
        '            if((HudManager.nbParachut > 0 || Global.infiniteStamina) && _playAnimation("startGlide",true,this._backToGlide))\n'
        "            {\n"
        "               _speedY = 0;\n"
        "               this._jumpY = Physics.GROUND_Y;\n"
        "               if(!Global.infiniteStamina)\n"
        "               {\n"
        "                  --HudManager.nbParachut;\n"
        "               }\n"
        "               Sounds.parachutOpen.read(0.85);\n"
        "            }"
    )
    source = _replace_exact(source, old_para, new_para, "src.characters.Rogue parachute")

    old_death = (
        "         if((x < Physics.X_DEATH || y > Physics.Y_DEATH) && HudManager.nbLife == 0)"
    )
    new_death = (
        "         if(Global.godMode)\n"
        "         {\n"
        "            if(y > Physics.Y_DEATH - 60)\n"
        "            {\n"
        "               y = Physics.GROUND_Y - 60;\n"
        "               _speedY = _jumpStrenght;\n"
        "               this._hasDoubleJumped = false;\n"
        "            }\n"
        "            if(x < Physics.X_DEATH + 60)\n"
        "            {\n"
        "               x = 150;\n"
        "            }\n"
        "         }\n"
        "         if((x < Physics.X_DEATH || y > Physics.Y_DEATH) && HudManager.nbLife == 0)"
    )
    source = _replace_exact(source, old_death, new_death, "src.characters.Rogue godMode rescue")

    old_hang = (
        "      private function _manageHang(e:Event) : void\n"
        "      {\n"
        "         if(!Rope.lastRope.hitTestPoint(x,y - HANG_POINT_Y,true))"
    )
    new_hang = (
        "      private function _manageHang(e:Event) : void\n"
        "      {\n"
        "         var hangPt:Point = Global.main.localToGlobal(new Point(x,y - HANG_POINT_Y));\n"
        "         if(!Rope.lastRope.hitTestPoint(hangPt.x,hangPt.y,true))"
    )
    source = _replace_exact(source, old_hang, new_hang, "src.characters.Rogue._manageHang")

    old_dj = (
        "      private function _doubleJump(pStrenght:Number) : void\n"
        "      {\n"
        "         if(!this._hasDoubleJumped && HudManager.nbDoubleJump > 0)\n"
        "         {\n"
        '            StatsManager.general.increase("doubleJumpPerformed");\n'
        "            --HudManager.nbDoubleJump;"
    )
    new_dj = (
        "      private function _doubleJump(pStrenght:Number) : void\n"
        "      {\n"
        "         if(!this._hasDoubleJumped && (HudManager.nbDoubleJump > 0 || Global.infiniteStamina))\n"
        "         {\n"
        '            StatsManager.general.increase("doubleJumpPerformed");\n'
        "            if(!Global.infiniteStamina)\n"
        "            {\n"
        "               --HudManager.nbDoubleJump;\n"
        "            }"
    )
    source = _replace_exact(source, old_dj, new_dj, "src.characters.Rogue._doubleJump")

    old_throw = (
        "      private function _throw() : void\n"
        "      {\n"
        '         if(HudManager.nbDagger > 0 && _playAnimation("throw",true,this._backToCheckGround))\n'
        "         {\n"
        "            this._hasPushedParachut = false;\n"
        "            this.addEventListener(Event.ENTER_FRAME,this._manageDagger);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _manageDagger(e:Event) : void\n"
        "      {\n"
        "         var dagger:Dagger = null;\n"
        '         if(currentMove.currentLabel == "throwed")\n'
        "         {\n"
        "            --HudManager.nbDagger;"
    )
    new_throw = (
        "      private function _throw() : void\n"
        "      {\n"
        '         if((HudManager.nbDagger > 0 || Global.infiniteAmmo) && _playAnimation("throw",true,this._backToCheckGround))\n'
        "         {\n"
        "            this._hasPushedParachut = false;\n"
        "            this.addEventListener(Event.ENTER_FRAME,this._manageDagger);\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _manageDagger(e:Event) : void\n"
        "      {\n"
        "         var dagger:Dagger = null;\n"
        '         if(currentMove.currentLabel == "throwed")\n'
        "         {\n"
        "            if(!Global.infiniteAmmo)\n"
        "            {\n"
        "               --HudManager.nbDagger;\n"
        "            }"
    )
    source = _replace_exact(source, old_throw, new_throw, "src.characters.Rogue._throw/_manageDagger")

    old_hit = (
        "      private function _hit(e:Event) : void\n"
        "      {\n"
        "         var armorLost:ArmorLost = null;\n"
        "         if(!this._recoverDelay.running)"
    )
    new_hit = (
        "      private function _hit(e:Event) : void\n"
        "      {\n"
        "         var armorLost:ArmorLost = null;\n"
        "         if(Global.godMode)\n"
        "         {\n"
        "            return;\n"
        "         }\n"
        "         if(!this._recoverDelay.running)"
    )
    return _replace_exact(source, old_hit, new_hit, "src.characters.Rogue._hit")


def _patch_dagger(source: str) -> str:
    """Fix logical spawn coordinates via Service.x/y and extend despawn past Global.viewWidth."""
    source = _replace_exact(
        source,
        "   import system.*;",
        "   import system.*;\n"
        "   import utils.Service;",
        "src.characters.Dagger imports",
    )
    source = _replace_exact(
        source,
        "         x = pX + pThrower.x + pThrower.parent.x;\n"
        "         y = pY + pThrower.y + pThrower.parent.y;",
        "         x = pX + Service.x(pThrower);\n"
        "         y = pY + Service.y(pThrower);",
        "src.characters.Dagger spawn coords",
    )
    return _replace_exact(
        source,
        "         if(x > 2000 || this._dagger.currentFrame == this._dagger.totalFrames)",
        "         if(x > Math.max(2000,Global.viewWidth + 400) || this._dagger.currentFrame == this._dagger.totalFrames)",
        "src.characters.Dagger._manage",
    )


def _patch_enemy(source: str) -> str:
    """Widen Enemy in-sight trigger to Global.viewWidth + width."""
    return _replace_exact(
        source,
        "         if(Service.x(this) < 800 + width)",
        "         if(Service.x(this) < Global.viewWidth + width)",
        "src.characters.enemies.Enemy._manageInSight",
    )


def _patch_archer(source: str) -> str:
    """Keep Archer engagement distance balanced in widescreen without unfair off-screen sniping."""
    source = _replace_exact(
        source,
        "   import utils.*;",
        "   import system.Global;\n"
        "   import utils.*;",
        "src.characters.enemies.Archer imports",
    )
    return _replace_exact(
        source,
        "         if(Service.x(this) < 780 && _distX() <= _distActionX && _distY() <= _distActionY && Game.rogue.x < x + parent.x)",
        "         if(Service.x(this) < Math.min(Global.viewWidth - 25,Math.max(780,Game.rogue.x + 650)) && _distX() <= _distActionX && _distY() <= _distActionY && Game.rogue.x < Service.x(this))",
        "src.characters.enemies.Archer._manageReaction",
    )


def _patch_menu(source: str) -> str:
    """Preserve Global.viewportX/viewportY, hide ButtonFacebook, and strip Facebook share/link handlers."""
    source = _replace_exact(
        source,
        '      _button = new ButtonMax(new ButtonFacebook(),Screens.titleButtons2,"",141,28,_pressFacebookLink);',
        '      _button = new ButtonMax(new ButtonFacebook(),Screens.titleButtons2,"",141,28,_pressFacebookLink);\n'
        "      _button.visible = false;\n"
        "      _button.mouseEnabled = false;\n"
        "      _button.mouseChildren = false;\n"
        "      _button.buttonMode = false;\n"
        "      _button.enabled = false;",
        "src.users.menu.Menu hide ButtonFacebook",
    )
    source = _replace_exact(
        source,
        "         Global.main.x = 0;\n"
        "         Global.main.y = 0;",
        "         Global.main.x = Global.viewportX;\n"
        "         Global.main.y = Global.viewportY;",
        "src.users.menu.Menu.initialize",
    )
    old_fb = (
        "      private static function _pressFacebookScore(e:MouseEvent) : void\n"
        "      {\n"
        '         var url:String = "http://www.facebook.com/share.php?u=http://www.kongregate.com/games/SoulGame/the-soul-driver";\n'
        "         var request:URLRequest = new URLRequest(url);\n"
        '         navigateToURL(request,"_blank");\n'
        "      }\n"
        "      \n"
        "      private static function _pressFacebookLink(e:MouseEvent) : void\n"
        "      {\n"
        '         var url:String = "http://www.facebook.com/pages/SoulGame/266899053408193";\n'
        "         var request:URLRequest = new URLRequest(url);\n"
        '         navigateToURL(request,"_blank");\n'
        "      }"
    )
    new_fb = (
        "      private static function _pressFacebookScore(e:MouseEvent) : void\n"
        "      {\n"
        "      }\n"
        "      \n"
        "      private static function _pressFacebookLink(e:MouseEvent) : void\n"
        "      {\n"
        "      }"
    )
    return _replace_exact(source, old_fb, new_fb, "src.users.menu.Menu strip Facebook handlers")


def _patch_screens(source: str) -> str:
    """Configure fullViewport and full-bleed widescreen menu background expansion flags."""
    return _replace_exact(
        source,
        "      public function Screens()",
        "      hud.fullViewport = true;\n"
        "      hint.fullViewport = true;\n"
        "      title.expandTitleScene = true;\n"
        "      loots.expandBackground = true;\n"
        "      pause.expandBackground = true;\n"
        "      pauseButtons.expandBackground = true;\n"
        "      gameOverButtons.expandBackground = true;\n"
        "      generalStats.expandBackground = true;\n"
        "      challenges.expandBackground = true;\n"
        "      custom.expandBackground = true;\n"
        "      missions.expandBackground = true;\n"
        "      challengeResult.expandBackground = true;\n"
        "      \n"
        "      public function Screens()",
        "src.users.menu.Screens viewport flags",
    )


def _patch_game(source: str) -> str:
    """Track Game.running, lay out widescreen world layers, route Outro to uiRoot, add updateLayout."""
    source = _replace_exact(
        source,
        "   import flash.events.MouseEvent;",
        "   import flash.events.MouseEvent;\n"
        "   import flash.geom.Rectangle;",
        "src.system.Game imports",
    )
    old_fields = "      private static var _outro:Outro;"
    new_fields = (
        "      private static var _outro:Outro;\n"
        "      \n"
        "      private static var _running:Boolean = false;\n"
        "      \n"
        "      private static var _landscape3:Landscape3;\n"
        "      \n"
        "      private static var _landscape2:Background;\n"
        "      \n"
        "      private static var _landscape1:Background;\n"
        "      \n"
        "      private static var _landscape0:Background;\n"
        "      \n"
        "      private static var _ground:Background;\n"
        "      \n"
        "      private static var _sunEffect:SunEffect;"
    )
    source = _replace_exact(source, old_fields, new_fields, "src.system.Game fields")

    source = _replace_exact(
        source,
        "      public static function stop() : void\n"
        "      {\n"
        "         _gamePaused = false;",
        "      public static function stop() : void\n"
        "      {\n"
        "         _running = false;\n"
        "         _gamePaused = false;",
        "src.system.Game.stop",
    )

    source = _replace_exact(
        source,
        "         Screens.pause.show();",
        "         Screens.pause.show(Global.stage,0,0,true);",
        "src.system.Game.pause mask",
    )

    old_init = (
        "      private static function _initialize() : void\n"
        "      {\n"
        "         _gamePaused = false;\n"
        "         Sounds.titleMusic.stop();\n"
        "         Global.main.x = 0;\n"
        "         Global.main.y = 0;"
    )
    new_init = (
        "      private static function _initialize() : void\n"
        "      {\n"
        "         _running = true;\n"
        "         _gamePaused = false;\n"
        "         Sounds.titleMusic.stop();\n"
        "         Global.main.x = Global.viewportX;\n"
        "         Global.main.y = Global.viewportY;"
    )
    source = _replace_exact(source, old_init, new_init, "src.system.Game._initialize")

    old_add_graphics = (
        "      private static function _addGraphics() : void\n"
        "      {\n"
        "         var sunEffect:SunEffect = null;\n"
        "         Service.cleanContainer(Global.main,0);\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         Screens.hud.show();\n"
        "         var blackScreen:BlackScreen = new BlackScreen(0,1.8);\n"
        "         _sequences = new Sprite();\n"
        "         _projectiles = new Sprite();\n"
        "         _foreground = new Sprite();\n"
        "         _dust = new Sprite();\n"
        "         _npc = new Sprite();\n"
        "         _rogue = new Rogue();\n"
        "         _floor = new Block();\n"
        "         sunEffect = new SunEffect();\n"
        "         var landscape3:Landscape3 = new Landscape3();\n"
        "         var landscape2:Background = new Background(new Landscape2(),0.25);\n"
        "         var landscape1:Background = new Background(new Landscape1(),0.42);\n"
        "         var landscape0:Background = new Background(new Landscape0(),0.64);\n"
        "         var ground:Background = new Background(new Ground(),1);\n"
        "         Global.main.addChild(landscape3);\n"
        "         Global.main.addChild(landscape2);\n"
        "         Global.main.addChild(landscape1);\n"
        "         Global.main.addChild(landscape0);\n"
        "         Global.main.addChild(CloudsGenerator.clouds);\n"
        "         Global.main.addChild(ground);\n"
        "         Global.main.addChild(_npc);\n"
        "         Global.main.addChild(_floor);\n"
        "         Global.main.addChild(sunEffect);\n"
        "         Global.main.addChild(_sequences);\n"
        "         Global.main.addChild(_dust);\n"
        "         Global.main.addChild(_rogue);\n"
        "         Global.main.addChild(_projectiles);\n"
        "         Global.main.addChild(_foreground);\n"
        "         sunEffect.x = 700;\n"
        "         sunEffect.y = 200;\n"
        "         _floor.width = 1600;\n"
        "         _floor.solidFloor = true;\n"
        "         _floor.y = Physics.GROUND_Y;\n"
        "         _floor.x = 400;\n"
        "         Block.lastFloor = _floor;\n"
        "      }"
    )
    new_add_graphics = (
        "      public static function updateLayout() : void\n"
        "      {\n"
        "         if(_landscape3)\n"
        "         {\n"
        "            _landscape3.scaleX = (Global.viewWidth + 160) / 900;\n"
        "            _landscape3.x = -80 + 50 * _landscape3.scaleX;\n"
        "         }\n"
        "         if(_landscape2)\n"
        "         {\n"
        "            _landscape2.updateLayout();\n"
        "         }\n"
        "         if(_landscape1)\n"
        "         {\n"
        "            _landscape1.updateLayout();\n"
        "         }\n"
        "         if(_landscape0)\n"
        "         {\n"
        "            _landscape0.updateLayout();\n"
        "         }\n"
        "         if(_ground)\n"
        "         {\n"
        "            _ground.updateLayout();\n"
        "         }\n"
        "         if(_sunEffect)\n"
        "         {\n"
        "            _sunEffect.x = Global.viewWidth - 100;\n"
        "         }\n"
        "         if(_floor)\n"
        "         {\n"
        "            _floor.width = Math.max(1600,Global.viewWidth * 2);\n"
        "            _floor.x = Global.viewWidth * 0.5;\n"
        "         }\n"
        "         if(_outro && _outro.parent)\n"
        "         {\n"
        "            _outro.x = Global.centerOffsetX;\n"
        "         }\n"
        "         HudManager.updateLayout();\n"
        "      }\n"
        "      \n"
        "      private static function _addGraphics() : void\n"
        "      {\n"
        "         Service.cleanContainer(Global.main,0);\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         Screens.hud.show();\n"
        "         var blackScreen:BlackScreen = new BlackScreen(0,1.8);\n"
        "         _sequences = new Sprite();\n"
        "         _projectiles = new Sprite();\n"
        "         _foreground = new Sprite();\n"
        "         _dust = new Sprite();\n"
        "         _npc = new Sprite();\n"
        "         _rogue = new Rogue();\n"
        "         _floor = new Block();\n"
        "         _sunEffect = new SunEffect();\n"
        "         _landscape3 = new Landscape3();\n"
        "         _landscape2 = new Background(new Landscape2(),0.25);\n"
        "         _landscape1 = new Background(new Landscape1(),0.42);\n"
        "         _landscape0 = new Background(new Landscape0(),0.64);\n"
        "         _ground = new Background(new Ground(),1);\n"
        "         Global.main.addChild(_landscape3);\n"
        "         Global.main.addChild(_landscape2);\n"
        "         Global.main.addChild(_landscape1);\n"
        "         Global.main.addChild(_landscape0);\n"
        "         Global.main.addChild(CloudsGenerator.clouds);\n"
        "         Global.main.addChild(_ground);\n"
        "         Global.main.addChild(_npc);\n"
        "         Global.main.addChild(_floor);\n"
        "         Global.main.addChild(_sunEffect);\n"
        "         Global.main.addChild(_sequences);\n"
        "         Global.main.addChild(_dust);\n"
        "         Global.main.addChild(_rogue);\n"
        "         Global.main.addChild(_projectiles);\n"
        "         Global.main.addChild(_foreground);\n"
        "         _sunEffect.y = 200;\n"
        "         _floor.solidFloor = true;\n"
        "         _floor.y = Physics.GROUND_Y;\n"
        "         updateLayout();\n"
        "         Block.lastFloor = _floor;\n"
        "      }"
    )
    source = _replace_exact(source, old_add_graphics, new_add_graphics, "src.system.Game._addGraphics")

    old_outro = (
        "         _outro = new Outro();\n"
        '         var buttonSkip:ButtonMax = new ButtonMax(new ButtonSkip(),_outro,"skip",400,582,_pressSkipOutro,Texts.buttonSkip);\n'
        "         Global.stage.addChild(_outro);"
    )
    new_outro = (
        "         _outro = new Outro();\n"
        "         _outro.x = Global.centerOffsetX;\n"
        "         _outro.y = 0;\n"
        "         _outro.scrollRect = new Rectangle(0,0,800,600);\n"
        '         var buttonSkip:ButtonMax = new ButtonMax(new ButtonSkip(),_outro,"skip",400,582,_pressSkipOutro,Texts.buttonSkip);\n'
        "         Global.uiRoot.addChild(_outro);"
    )
    source = _replace_exact(source, old_outro, new_outro, "src.system.Game.playOutro")

    source = _replace_exact(
        source,
        "         _outro.removeEventListener(AnimationEvent.COMPLETE,_backToGameOver);\n"
        "         Global.stage.removeChild(_outro);",
        "         _outro.removeEventListener(AnimationEvent.COMPLETE,_backToGameOver);\n"
        "         if(_outro && _outro.parent)\n"
        "         {\n"
        "            _outro.parent.removeChild(_outro);\n"
        "         }",
        "src.system.Game._backToGameOver",
    )
    source = _replace_exact(
        source,
        "         _outro.removeEventListener(AnimationEvent.COMPLETE,_backToLoots);\n"
        "         Global.stage.removeChild(_outro);",
        "         _outro.removeEventListener(AnimationEvent.COMPLETE,_backToLoots);\n"
        "         if(_outro && _outro.parent)\n"
        "         {\n"
        "            _outro.parent.removeChild(_outro);\n"
        "         }",
        "src.system.Game._backToLoots",
    )

    source = _replace_exact(
        source,
        "      public static function deactivate(e:Event = null) : void\n"
        "      {\n"
        "         if(!_gamePaused && !_pauseLocked)",
        "      public static function deactivate(e:Event = null) : void\n"
        "      {\n"
        "         if(_running && !_gamePaused && !_pauseLocked)",
        "src.system.Game.deactivate",
    )

    old_end = (
        "      public static function set completed(p:Boolean) : void\n"
        "      {\n"
        "         _completed = p;\n"
        "      }\n"
        "   }"
    )
    new_end = (
        "      public static function set completed(p:Boolean) : void\n"
        "      {\n"
        "         _completed = p;\n"
        "      }\n"
        "      \n"
        "      public static function get running() : Boolean\n"
        "      {\n"
        "         return _running;\n"
        "      }\n"
        "   }"
    )
    return _replace_exact(source, old_end, new_end, "src.system.Game.running")


def _patch_main(source: str) -> str:
    """Wire viewport init, full-bleed preloader/logos, resize handler, and ExternalInterface rsTrainer."""
    old_imports = (
        "   import flash.events.MouseEvent;\n"
        "   import flash.net.URLRequest;"
    )
    new_imports = (
        "   import flash.events.MouseEvent;\n"
        "   import flash.external.ExternalInterface;\n"
        "   import flash.geom.Rectangle;\n"
        "   import flash.net.URLRequest;\n"
        "   import flash.utils.Dictionary;"
    )
    source = _replace_exact(source, old_imports, new_imports, "src.Main flash imports")

    old_iface_imports = (
        "   import interfaces.Preloader;\n"
        "   import interfaces.TextFieldMax;"
    )
    new_iface_imports = (
        "   import interfaces.InterfaceEvent;\n"
        "   import interfaces.Preloader;\n"
        "   import interfaces.Screen;\n"
        "   import interfaces.TextFieldMax;"
    )
    source = _replace_exact(source, old_iface_imports, new_iface_imports, "src.Main interface imports")

    old_src_imports = (
        "   import src.system.ContextMenuManager;\n"
        "   import src.system.SaveManager;"
    )
    new_src_imports = (
        "   import src.system.ContextMenuManager;\n"
        "   import src.system.Game;\n"
        "   import src.system.SaveManager;\n"
        "   import src.system.ScoreManager;\n"
        "   import src.system.StatsManager;\n"
        "   import src.users.hud.HudManager;\n"
        "   import src.users.menu.Screens;"
    )
    source = _replace_exact(source, old_src_imports, new_src_imports, "src.Main src imports")

    old_fields = "      private var _intro:Intro;"
    new_fields = (
        "      private var _intro:Intro;\n"
        "      \n"
        "      private var _initialized:Boolean = false;\n"
        "      \n"
        "      private var _soulGameLogo:SoulGameV1;\n"
        "      \n"
        "      private var _preloaderMetrics:Dictionary = new Dictionary(true);\n"
        "      \n"
        "      private var _soulGameMetrics:Dictionary = new Dictionary(true);"
    )
    source = _replace_exact(source, old_fields, new_fields, "src.Main fields")

    old_ctor = (
        "         super();\n"
        "         Global.stage = stage;\n"
        "         Global.main = this;\n"
        '         Log.View(940327,"0168b883575f492c","dcd53dd1dd904335bf710ab2249e27",root.loaderInfo);'
    )
    new_ctor = (
        "         super();\n"
        "         Global.stage = stage;\n"
        "         Global.main = this;\n"
        "         Global.initViewport();\n"
        "         if(this.preloader)\n"
        "         {\n"
        "            this.preloader.x = Global.centerOffsetX;\n"
        "            Screen.expandContainerBackgrounds(this.preloader,this._preloaderMetrics);\n"
        "         }\n"
        "         stage.addEventListener(Event.RESIZE,this._onStageResize);\n"
        "         if(ExternalInterface.available)\n"
        "         {\n"
        "            try\n"
        "            {\n"
        '               ExternalInterface.addCallback("rsTrainer",this._handleTrainer);\n'
        "            }\n"
        "            catch(e:Error)\n"
        "            {\n"
        "            }\n"
        "         }\n"
        '         Log.View(940327,"0168b883575f492c","dcd53dd1dd904335bf710ab2249e27",root.loaderInfo);'
    )
    source = _replace_exact(source, old_ctor, new_ctor, "src.Main constructor")

    old_init_end = (
        '         var buttonPlay:ButtonMax = new ButtonMax(new ButtonMedium(),this.preloader,"play",400,572,this._pressPlay);\n'
        "         Sounds.succes.read(0.25);\n"
        "      }"
    )
    new_init_end = (
        '         var buttonPlay:ButtonMax = new ButtonMax(new ButtonMedium(),this.preloader,"play",400,572,this._pressPlay);\n'
        "         Sounds.succes.read(0.25);\n"
        "         this._initialized = true;\n"
        "         this._onStageResize();\n"
        "      }"
    )
    source = _replace_exact(source, old_init_end, new_init_end, "src.Main._initialize end")

    source = _replace_exact(
        source,
        "         Settings.volumeMax = 1;\n"
        "         this._playLogoNotDoppler();",
        "         Settings.volumeMax = 1.8;\n"
        "         this._playLogoSoulGame();",
        "src.Main._pressPlay skip NotDoppler splash",
    )

    old_logos_intro = (
        "      private function _playLogoNotDoppler() : void\n"
        "      {\n"
        "         var button:NotDopplerButton = new NotDopplerButton();\n"
        "         var logo:NotDopplerLogo = new NotDopplerLogo();\n"
        "         stage.addChild(logo);\n"
        "         logo.play();\n"
        "         stage.addChild(button);\n"
        "         button.addEventListener(MouseEvent.CLICK,this.clickNotDoppler);\n"
        "         logo.addEventListener(AnimationEvent.COMPLETE,this._playLogoSoulGame);\n"
        "      }\n"
        "      \n"
        "      private function _playLogoSoulGame(e:Event) : void\n"
        "      {\n"
        "         Settings.volumeMax = 1.8;\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         Service.cleanContainer(Global.main,0);\n"
        "         var logo:SoulGameV1 = new SoulGameV1();\n"
        "         stage.addChild(logo);\n"
        "         Global.stage.addEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "      }\n"
        "      \n"
        "      public function startIntro(e:Event = null) : void\n"
        "      {\n"
        "         Menu.equipedSkin = 0;\n"
        '         Menu.equipedWeapon = "daggerRogue";\n'
        "         Global.stage.removeEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "         this._intro = new Intro();\n"
        "         stage.addChild(this._intro);\n"
        "         this._intro.play();\n"
        "         this._intro.addEventListener(AnimationEvent.COMPLETE,this._initializeMenu);\n"
        "         var blackScreen:BlackScreen = new BlackScreen(0,1);\n"
        '         var buttonSkip:ButtonMax = new ButtonMax(new ButtonSkip(),this._intro,"skip",400,582,this._initializeMenu,Texts.buttonSkip);\n'
        "      }"
    )
    new_logos_intro = (
        "      private function _playLogoNotDoppler() : void\n"
        "      {\n"
        "         this._playLogoSoulGame();\n"
        "      }\n"
        "      \n"
        "      private function _playLogoSoulGame(e:Event = null) : void\n"
        "      {\n"
        "         Settings.volumeMax = 1.8;\n"
        "         Service.cleanContainer(Global.stage,1);\n"
        "         Service.cleanContainer(Global.main,0);\n"
        "         this._soulGameLogo = new SoulGameV1();\n"
        "         this._soulGameLogo.x = Global.centerOffsetX;\n"
        "         this._soulGameLogo.y = 0;\n"
        "         Global.uiRoot.addChild(this._soulGameLogo);\n"
        "         Screen.expandContainerBackgrounds(this._soulGameLogo,this._soulGameMetrics);\n"
        "         Global.stage.addEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "      }\n"
        "      \n"
        "      public function startIntro(e:Event = null) : void\n"
        "      {\n"
        "         Menu.equipedSkin = 0;\n"
        '         Menu.equipedWeapon = "daggerRogue";\n'
        "         Global.stage.removeEventListener(SystemEvent.SOULGAME_LOGO_END,this.startIntro);\n"
        "         if(this._soulGameLogo && this._soulGameLogo.parent)\n"
        "         {\n"
        "            this._soulGameLogo.parent.removeChild(this._soulGameLogo);\n"
        "         }\n"
        "         this._intro = new Intro();\n"
        "         this._intro.x = Global.centerOffsetX;\n"
        "         this._intro.y = 0;\n"
        "         this._intro.scrollRect = new Rectangle(0,0,800,600);\n"
        "         Global.uiRoot.addChild(this._intro);\n"
        "         this._intro.play();\n"
        "         this._intro.addEventListener(AnimationEvent.COMPLETE,this._initializeMenu);\n"
        "         var blackScreen:BlackScreen = new BlackScreen(0,1);\n"
        '         var buttonSkip:ButtonMax = new ButtonMax(new ButtonSkip(),this._intro,"skip",400,582,this._initializeMenu,Texts.buttonSkip);\n'
        "      }"
    )
    source = _replace_exact(source, old_logos_intro, new_logos_intro, "src.Main logos and intro")

    old_click_nd = (
        "      public function clickNotDoppler(e:MouseEvent) : void\n"
        "      {\n"
        '         var url:String = "http://www.notdoppler.com/?ref=roguesoul";\n'
        "         var request:URLRequest = new URLRequest(url);\n"
        '         navigateToURL(request,"_blank");\n'
        "      }"
    )
    new_click_nd = (
        "      public function clickNotDoppler(e:MouseEvent) : void\n"
        "      {\n"
        "      }"
    )
    source = _replace_exact(source, old_click_nd, new_click_nd, "src.Main strip clickNotDoppler")

    old_end = (
        "      private function _awardCondition() : Boolean\n"
        "      {\n"
        "         return !Tutorial.running && !Challenge.running;\n"
        "      }\n"
        "   }"
    )
    new_end = (
        "      private function _awardCondition() : Boolean\n"
        "      {\n"
        "         return !Tutorial.running && !Challenge.running;\n"
        "      }\n"
        "      \n"
        "      private function _onStageResize(e:Event = null) : void\n"
        "      {\n"
        "         Global.updateViewport();\n"
        "         if(this.preloader && this.preloader.parent)\n"
        "         {\n"
        "            this.preloader.x = Global.centerOffsetX;\n"
        "            Screen.expandContainerBackgrounds(this.preloader,this._preloaderMetrics);\n"
        "         }\n"
        "         if(this._soulGameLogo && this._soulGameLogo.parent)\n"
        "         {\n"
        "            this._soulGameLogo.x = Global.centerOffsetX;\n"
        "            Screen.expandContainerBackgrounds(this._soulGameLogo,this._soulGameMetrics);\n"
        "         }\n"
        "         if(this._intro && this._intro.parent)\n"
        "         {\n"
        "            this._intro.x = Global.centerOffsetX;\n"
        "         }\n"
        "         if(this._initialized)\n"
        "         {\n"
        "            Screen.updateViewportLayout();\n"
        "            Game.updateLayout();\n"
        "            Tutorial.updateLayout();\n"
        "            StatsManager.updateLayout();\n"
        "         }\n"
        "      }\n"
        "      \n"
        "      private function _handleTrainer(action:String, arg:* = null) : String\n"
        "      {\n"
        '         var flag:Boolean = arg === true || arg === 1 || arg === "true" || arg === "1";\n'
        "         var numVal:Number = NaN;\n"
        "         var amount:int = 0;\n"
        "         var key:String = null;\n"
        "         var aw:Award = null;\n"
        '         if(action == "setGodMode")\n'
        "         {\n"
        "            Global.godMode = flag;\n"
        "         }\n"
        '         else if(action == "setInfiniteAmmo")\n'
        "         {\n"
        "            Global.infiniteAmmo = flag;\n"
        "         }\n"
        '         else if(action == "setInfiniteStamina")\n'
        "         {\n"
        "            Global.infiniteStamina = flag;\n"
        "         }\n"
        '         else if(action == "setScrollTempo")\n'
        "         {\n"
        "            numVal = Number(arg);\n"
        "            if(!isNaN(numVal))\n"
        "            {\n"
        "               if(numVal < 0.3)\n"
        "               {\n"
        "                  numVal = 0.3;\n"
        "               }\n"
        "               if(numVal > 1.5)\n"
        "               {\n"
        "                  numVal = 1.5;\n"
        "               }\n"
        "               Global.scrollTempo = numVal;\n"
        "            }\n"
        "         }\n"
        '         else if(action == "setFps")\n'
        "         {\n"
        "            numVal = Number(arg);\n"
        "            if(!isNaN(numVal) && Global.stage)\n"
        "            {\n"
        "               if(numVal < 8)\n"
        "               {\n"
        "                  numVal = 8;\n"
        "               }\n"
        "               if(numVal > 60)\n"
        "               {\n"
        "                  numVal = 60;\n"
        "               }\n"
        "               Global.stage.frameRate = numVal;\n"
        "            }\n"
        "         }\n"
        '         else if(action == "addSoulons")\n'
        "         {\n"
        "            if(this._initialized && Game.running)\n"
        "            {\n"
        "               amount = int(arg);\n"
        "               if(amount != 0)\n"
        "               {\n"
        "                  ScoreManager.increaseScore(amount,true);\n"
        "               }\n"
        "            }\n"
        "         }\n"
        '         else if(action == "refillArmor")\n'
        "         {\n"
        "            if(this._initialized && Game.running)\n"
        "            {\n"
        "               HudManager.nbArmor = 1;\n"
        "               HudManager.nbLife = HudManager.nbLife + 1;\n"
        "            }\n"
        "         }\n"
        '         else if(action == "unlockAll")\n'
        "         {\n"
        "            if(this._initialized)\n"
        "            {\n"
        "               for(key in Award.LIST)\n"
        "               {\n"
        "                  aw = Award.LIST[key] as Award;\n"
        "                  if(aw)\n"
        "                  {\n"
        "                     aw.forceUnlock();\n"
        "                  }\n"
        "               }\n"
        '               StatsManager.general.storeMax("medalDistance",4);\n'
        '               StatsManager.general.storeMax("medalReward",4);\n'
        '               StatsManager.general.storeMax("medalchallenge1",4);\n'
        '               StatsManager.general.storeMax("medalchallenge2",4);\n'
        '               StatsManager.general.storeMax("medalchallenge3",4);\n'
        '               StatsManager.general.storeMax("medalchallenge4",4);\n'
        '               StatsManager.general.storeMax("medalchallenge5",4);\n'
        "               Challenge.unlocked = true;\n"
        "               Game.completed = true;\n"
        "               Tutorial.done = true;\n"
        "               SaveManager.saveStats();\n"
        "               SaveManager.saveSystemInfo();\n"
        "               SaveManager.saveAward();\n"
        "               Global.stage.dispatchEvent(new Event(InterfaceEvent.AWARD_ICON_UPDATE));\n"
        "               if(Screens.loots && Screens.loots.isVisible)\n"
        "               {\n"
        '                  TextFields.lootComplete.setText = Awards.percentAwardsWon() + "% COMPLETE";\n'
        "               }\n"
        "            }\n"
        "         }\n"
        '         else if(action == "setWidescreen")\n'
        "         {\n"
        "            Global.widescreen = flag;\n"
        "            this._onStageResize();\n"
        "         }\n"
        "         var isRunning:Boolean = this._initialized && Game.running;\n"
        "         var curSoulons:int = isRunning ? int(ScoreManager.score) : 0;\n"
        "         var curArmor:int = isRunning ? HudManager.nbArmor : 0;\n"
        "         var curProj:int = isRunning ? HudManager.nbDagger : 0;\n"
        "         var curFps:Number = Global.stage ? Global.stage.frameRate : 30;\n"
        '         return "{\\"game\\":\\"rs1\\"" + ",\\"running\\":" + (isRunning ? "true" : "false") + ",\\"godMode\\":" + (Global.godMode ? "true" : "false") + ",\\"infiniteAmmo\\":" + (Global.infiniteAmmo ? "true" : "false") + ",\\"infiniteStamina\\":" + (Global.infiniteStamina ? "true" : "false") + ",\\"scrollTempo\\":" + Global.scrollTempo + ",\\"fps\\":" + curFps + ",\\"widescreen\\":" + (Global.widescreen ? "true" : "false") + ",\\"viewWidth\\":" + Math.round(Global.viewWidth) + ",\\"soulons\\":" + curSoulons + ",\\"stars\\":0" + ",\\"nbArmor\\":" + curArmor + ",\\"nbProj\\":" + curProj + "}";\n'
        "      }\n"
        "   }"
    )
    return _replace_exact(source, old_end, new_end, "src.Main resize and trainer")


# ---------------------------------------------------------------------------
# Declarative Patch Registry (ordered by dependency compilation tier)
# ---------------------------------------------------------------------------

PATCHES: tuple[PatchSpec, ...] = (
    # --- Tier 1: Foundation APIs & standalone Layer A fixes ---
    PatchSpec(
        patch_id="A1",
        layer="A",
        tier=1,
        class_name="mochi.MochiBot",
        rel_script_path="mochi/MochiBot.as",
        summary="Disable dead core.mochibot.com HTTP loader beacon",
        transform=_patch_mochi_bot,
        must_contain=("return null;",),
        must_not_contain=("core.mochibot.com",),
    ),
    PatchSpec(
        patch_id="A2",
        layer="A",
        tier=1,
        class_name="Playtomic.Log",
        rel_script_path="Playtomic/Log.as",
        summary="Turn Playtomic View/Play/CustomMetric into clean no-ops",
        transform=_patch_playtomic_log,
        must_contain=("public static function View(", "public static function Play() : void"),
        must_not_contain=('Send("p/"', 'Send("c/"'),
    ),
    PatchSpec(
        patch_id="A4",
        layer="A",
        tier=1,
        class_name="sounds.SoundMax",
        rel_script_path="sounds/SoundMax.as",
        summary="Fix TweenEvent listener cleanup in _endFade and prevent read() fade self-kill",
        transform=_patch_soundmax,
        must_contain=(
            "this._tween.removeEventListener(TweenEvent.MOTION_CHANGE,this._applyFade);",
            "this._tween.removeEventListener(TweenEvent.MOTION_FINISH,this._endFade);",
            "this._stopAfterFade = false;",
        ),
        must_not_contain=(
            "this._tween.removeEventListener(Event.ENTER_FRAME,this._applyFade);",
        ),
    ),
    PatchSpec(
        patch_id="B1",
        layer="B+C",
        tier=1,
        class_name="system.Global",
        rel_script_path="system/Global.as",
        summary="Add NO_SCALE viewport controller, Global.uiRoot, cinema backdrop/bars, and trainer flags",
        transform=_patch_global,
        must_contain=(
            "public static function initViewport()",
            "public static function updateViewport()",
            "public static function get uiRoot() : Sprite",
            "public static var godMode:Boolean = false;",
            "public static var scrollTempo:Number = 1;",
        ),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="C4",
        layer="C",
        tier=1,
        class_name="system.Award",
        rel_script_path="system/Award.as",
        summary="Expose forceUnlock() for deterministic award unlock & SharedObject flush",
        transform=_patch_award,
        must_contain=("public function forceUnlock() : void",),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B8a",
        layer="B",
        tier=1,
        class_name="src.users.menu.TextFields",
        rel_script_path="src/users/menu/TextFields.as",
        summary="Expose fpsLabel as public static var for right-anchored HUD layout",
        transform=_patch_textfields,
        must_contain=('public static var fpsLabel:TextFieldMax = new TextFieldMax(HudManager.texts,595,12,Texts.cleanSmall,"fps");',),
        must_not_contain=(),
    ),
    # --- Tier 2: Core engine, viewport consumers, gameplay & trainer hooks ---
    PatchSpec(
        patch_id="B2",
        layer="B",
        tier=2,
        class_name="utils.Service",
        rel_script_path="utils/Service.as",
        summary="Protect Global.uiRoot in cleanContainer and stop Service.x/y at Global.main/uiRoot",
        transform=_patch_service,
        must_contain=(
            "cleanContainer(Global.uiRoot,0);",
            "pDOC.parent != Global.main && pDOC.parent != Global.uiRoot",
        ),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B3",
        layer="B",
        tier=2,
        class_name="effects.Effects",
        rel_script_path="effects/Effects.as",
        summary="Anchor Global.main shakes around (Global.viewportX, Global.viewportY) scaled by viewScale",
        transform=_patch_effects,
        must_contain=("Global.viewportX + pX * Global.viewScale", "Global.viewportY + pY * Global.viewScale"),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B4a",
        layer="B",
        tier=2,
        class_name="effects.BlackScreen",
        rel_script_path="effects/BlackScreen.as",
        summary="Attach BlackScreen to Global.uiRoot spanning Global.viewWidth + 40 x 640",
        transform=_patch_black_screen,
        must_contain=("Global.uiRoot.addChild(this);", "Global.viewWidth + 40"),
        must_not_contain=("Global.stage.addChild",),
    ),
    PatchSpec(
        patch_id="B4b",
        layer="B",
        tier=2,
        class_name="effects.FlashScreen",
        rel_script_path="effects/FlashScreen.as",
        summary="Route FlashScreen to Global.uiRoot spanning Global.viewWidth + 40 x 640",
        transform=_patch_flash_screen,
        must_contain=("Global.uiRoot", "Global.viewWidth + 40"),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B7d",
        layer="B",
        tier=2,
        class_name="effects.CloudsGenerator",
        rel_script_path="effects/CloudsGenerator.as",
        summary="Spawn clouds past Global.viewWidth and populate initial clouds across viewport",
        transform=_patch_clouds_generator,
        must_contain=("Global.viewWidth + cloud.width",),
        must_not_contain=("cloud.x = 800 + cloud.width;",),
    ),
    PatchSpec(
        patch_id="B7j",
        layer="B",
        tier=2,
        class_name="effects.Particle",
        rel_script_path="effects/Particle.as",
        summary="Bound particles to logical Global.viewWidth x BASE_HEIGHT",
        transform=_patch_particle,
        must_contain=("Global.viewWidth + 10", "Global.BASE_HEIGHT + 10"),
        must_not_contain=("Global.stage.stageWidth", "Global.stage.stageHeight"),
    ),
    PatchSpec(
        patch_id="B8d",
        layer="B",
        tier=2,
        class_name="interfaces.Screen",
        rel_script_path="interfaces/Screen.as",
        summary="Route Screen to Global.uiRoot, center non-fullViewport screens, expand full-bleed menu backgrounds",
        transform=_patch_screen,
        must_contain=(
            "public var expandBackground:Boolean = false;",
            "public var expandTitleScene:Boolean = false;",
            "public static function expandContainerBackgrounds(",
            "public static function expandTitleAnime(",
            "public static function updateViewportLayout() : void",
            "Global.centerOffsetX",
            "Global.viewWidth + 40",
            "public function set fullViewport(p:Boolean) : void",
        ),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B8h",
        layer="B",
        tier=2,
        class_name="interfaces.Tooltip",
        rel_script_path="interfaces/Tooltip.as",
        summary="Attach Tooltip to Global.uiRoot and flip at logical Global.viewWidth - 300",
        transform=_patch_tooltip,
        must_contain=("Global.uiRoot.addChild(_container);", "Global.viewWidth - 300"),
        must_not_contain=("Global.stage.mouseX", "Global.stage.mouseY"),
    ),
    PatchSpec(
        patch_id="B5",
        layer="B",
        tier=2,
        class_name="src.scrollingElements.Background",
        rel_script_path="src/scrollingElements/Background.as",
        summary="Clone adjacent non-overlapping parallax tiles across Global.viewWidth + 100 and wrap by _loopWidth",
        transform=_patch_background,
        must_contain=(
            "getDefinitionByName(getQualifiedClassName(pGraphic))",
            "public function updateLayout() : void",
            "this._loopWidth",
        ),
        must_not_contain=("if(x < -width / 2)",),
    ),
    PatchSpec(
        patch_id="B7a",
        layer="B",
        tier=2,
        class_name="src.scrollingElements.Sequence",
        rel_script_path="src/scrollingElements/Sequence.as",
        summary="Spawn and complete Sequences relative to Global.viewWidth",
        transform=_patch_sequence,
        must_contain=("x = Global.viewWidth;", "x < Global.viewWidth - width"),
        must_not_contain=("x = 800;", "if(x < 800 - width)"),
    ),
    PatchSpec(
        patch_id="B7b",
        layer="B",
        tier=2,
        class_name="src.scrollingElements.DivePoint",
        rel_script_path="src/scrollingElements/DivePoint.as",
        summary="Fix Sequence/SeqZone/HayDive lookups via Service.findParent/findChild instead of indices 0/1",
        transform=_patch_dive_point,
        must_contain=(
            "Service.findParent(this,Sequence)",
            "Service.findChild(Game.sequences,SeqZone)",
            "Service.findChild(Game.foreground,HayDive)",
        ),
        must_not_contain=("Game.sequences.getChildAt(0)", "Game.sequences.getChildAt(1)"),
    ),
    PatchSpec(
        patch_id="B7k",
        layer="B",
        tier=2,
        class_name="src.scrollingElements.Item",
        rel_script_path="src/scrollingElements/Item.as",
        summary="Attach collected HUD-bound items to Global.uiRoot",
        transform=_patch_item,
        must_contain=("Global.uiRoot.addChild(this);",),
        must_not_contain=("Global.stage.addChild(this);",),
    ),
    PatchSpec(
        patch_id="B7l",
        layer="B",
        tier=2,
        class_name="src.scrollingElements.MarioFlag",
        rel_script_path="src/scrollingElements/MarioFlag.as",
        summary="Attach MarioFlag banner to Global.main logical world space",
        transform=_patch_mario_flag,
        must_contain=("Global.main.addChild(_flag);",),
        must_not_contain=("Global.stage.addChild(_flag);",),
    ),
    PatchSpec(
        patch_id="B7f",
        layer="B",
        tier=2,
        class_name="src.interactiveBoxes.Rope",
        rel_script_path="src/interactiveBoxes/Rope.as",
        summary="Convert Rogue hang point via Global.main.localToGlobal before shape hitTestPoint",
        transform=_patch_rope,
        must_contain=("Global.main.localToGlobal(",),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="C2",
        layer="C",
        tier=2,
        class_name="src.interactiveBoxes.Hole",
        rel_script_path="src/interactiveBoxes/Hole.as",
        summary="Guard floor drop over pits when Global.godMode is active",
        transform=_patch_hole,
        must_contain=("if(!Global.godMode)",),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="C3",
        layer="C",
        tier=2,
        class_name="src.system.ScrollingManager",
        rel_script_path="src/system/ScrollingManager.as",
        summary="Scale non-traveling scrollingSpeed by Global.scrollTempo",
        transform=_patch_scrolling_manager,
        must_contain=("Global.scrollTempo",),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B7c",
        layer="B",
        tier=2,
        class_name="src.system.SequenceManager",
        rel_script_path="src/system/SequenceManager.as",
        summary="Position SeqZone at Global.viewWidth + 1300",
        transform=_patch_sequence_manager,
        must_contain=("Global.viewWidth + 1300",),
        must_not_contain=("seqZone.x = 2100;",),
    ),
    PatchSpec(
        patch_id="B7e",
        layer="B",
        tier=2,
        class_name="src.system.NpcGenerator",
        rel_script_path="src/system/NpcGenerator.as",
        summary="Spawn NPCs off-screen past Global.viewWidth + 100",
        transform=_patch_npc_generator,
        must_contain=("Global.viewWidth + 100",),
        must_not_contain=("npc.x = 900 +",),
    ),
    PatchSpec(
        patch_id="B8c",
        layer="B",
        tier=2,
        class_name="src.system.ScoreManager",
        rel_script_path="src/system/ScoreManager.as",
        summary="Anchor score InfoBox to Global.viewWidth - 168 and comboBox to Global.viewWidth * 0.5",
        transform=_patch_score_manager,
        must_contain=("Global.viewWidth - 168", "Global.viewWidth * 0.5"),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B8g",
        layer="B",
        tier=2,
        class_name="src.system.StatsManager",
        rel_script_path="src/system/StatsManager.as",
        summary="Attach earned medals & tooltips to Global.uiRoot shifted by Global.centerOffsetX",
        transform=_patch_stats_manager,
        must_contain=("Global.uiRoot", "Global.centerOffsetX", "public static function updateLayout() : void"),
        must_not_contain=("Global.stage.addChild(_tipDistance)", "Global.stage.addChild(_tipReward)"),
    ),
    PatchSpec(
        patch_id="B8f",
        layer="B",
        tier=2,
        class_name="src.system.Tutorial",
        rel_script_path="src/system/Tutorial.as",
        summary="Attach Tutorial _menuBox to Global.uiRoot shifted by Global.centerOffsetX",
        transform=_patch_tutorial,
        must_contain=("Global.uiRoot.addChild(_menuBox);", "Global.centerOffsetX", "public static function updateLayout() : void"),
        must_not_contain=("Global.stage.addChild(_menuBox);",),
    ),
    PatchSpec(
        patch_id="B8b",
        layer="B",
        tier=2,
        class_name="src.users.hud.HudManager",
        rel_script_path="src/users/hud/HudManager.as",
        summary="Right-anchor HUD right widgets to Global.viewWidth and expose updateLayout()",
        transform=_patch_hud_manager,
        must_contain=(
            "public static function updateLayout() : void",
            "_hudRight.x = Global.viewWidth;",
            "_soulonIcon.x = Global.viewWidth - 30;",
            "TextFields.fpsLabel.x = Global.viewWidth - 205;",
        ),
        must_not_contain=("_hudRight.x = 800;",),
    ),
    PatchSpec(
        patch_id="B7g",
        layer="B+C",
        tier=2,
        class_name="src.characters.Rogue",
        rel_script_path="src/characters/Rogue.as",
        summary="Widescreen clamp, localToGlobal hang hitTest, godMode, infiniteAmmo, infiniteStamina",
        transform=_patch_rogue,
        must_contain=(
            "Global.viewWidth - 70",
            "Global.main.localToGlobal(",
            "Global.godMode",
            "Global.infiniteAmmo",
            "Global.infiniteStamina",
        ),
        must_not_contain=("Keys.rightHold && x < 730",),
    ),
    PatchSpec(
        patch_id="B7h",
        layer="B",
        tier=2,
        class_name="src.characters.Dagger",
        rel_script_path="src/characters/Dagger.as",
        summary="Spawn via Service.x/y and extend despawn to Math.max(2000, Global.viewWidth + 400)",
        transform=_patch_dagger,
        must_contain=("Service.x(pThrower)", "Math.max(2000,Global.viewWidth + 400)"),
        must_not_contain=("pThrower.parent.x",),
    ),
    PatchSpec(
        patch_id="B7i",
        layer="B",
        tier=2,
        class_name="src.characters.enemies.Enemy",
        rel_script_path="src/characters/enemies/Enemy.as",
        summary="Widen Enemy _manageInSight threshold to Global.viewWidth + width",
        transform=_patch_enemy,
        must_contain=("Global.viewWidth + width",),
        must_not_contain=("Service.x(this) < 800 + width",),
    ),
    PatchSpec(
        patch_id="B7m",
        layer="B",
        tier=2,
        class_name="src.characters.enemies.Archer",
        rel_script_path="src/characters/enemies/Archer.as",
        summary="Keep Archer shoot range balanced in widescreen",
        transform=_patch_archer,
        must_contain=("Math.min(Global.viewWidth - 25,Math.max(780,Game.rogue.x + 650))",),
        must_not_contain=("Service.x(this) < 780",),
    ),
    PatchSpec(
        patch_id="B8e",
        layer="B+D",
        tier=2,
        class_name="src.users.menu.Menu",
        rel_script_path="src/users/menu/Menu.as",
        summary="Preserve Global.viewportX/viewportY in Menu.initialize(), hide ButtonFacebook, and strip Facebook handlers",
        transform=_patch_menu,
        must_contain=(
            "Global.main.x = Global.viewportX;",
            "Global.main.y = Global.viewportY;",
            "_button.visible = false;",
            "_button.mouseEnabled = false;",
            "_button.mouseChildren = false;",
        ),
        must_not_contain=("Global.main.x = 0;", "facebook.com", "kongregate.com"),
    ),
    PatchSpec(
        patch_id="D1",
        layer="D",
        tier=2,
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
        must_not_contain=("notdoppler.com", "Play More Games"),
    ),
    # --- Tier 3: Depends on Tier 2 APIs (Screen.fullViewport, HudManager/Background.updateLayout) ---
    PatchSpec(
        patch_id="B8i",
        layer="B",
        tier=3,
        class_name="src.users.menu.Screens",
        rel_script_path="src/users/menu/Screens.as",
        summary="Configure fullViewport and full-bleed widescreen menu background expansion flags",
        transform=_patch_screens,
        must_contain=(
            "hud.fullViewport = true;",
            "hint.fullViewport = true;",
            "title.expandTitleScene = true;",
            "loots.expandBackground = true;",
            "pause.expandBackground = true;",
            "pauseButtons.expandBackground = true;",
            "gameOverButtons.expandBackground = true;",
            "generalStats.expandBackground = true;",
            "challenges.expandBackground = true;",
            "custom.expandBackground = true;",
            "missions.expandBackground = true;",
            "challengeResult.expandBackground = true;",
        ),
        must_not_contain=(),
    ),
    PatchSpec(
        patch_id="B6",
        layer="A+B+C",
        tier=3,
        class_name="src.system.Game",
        rel_script_path="src/system/Game.as",
        summary="Track Game.running, stretch sky/floor, anchor SunEffect, center Outro, add updateLayout()",
        transform=_patch_game,
        must_contain=(
            "public static function get running() : Boolean",
            "public static function updateLayout() : void",
            "Global.viewWidth + 160",
            "Math.max(1600,Global.viewWidth * 2)",
            "Global.viewWidth - 100",
            "Global.uiRoot.addChild(_outro);",
        ),
        must_not_contain=("Global.main.x = 0;", "Global.stage.addChild(_outro);"),
    ),
    # --- Tier 4: Depends on Game.running, Game.updateLayout, Tutorial/StatsManager/Screen.updateLayout ---
    PatchSpec(
        patch_id="A3",
        layer="A+D",
        tier=4,
        class_name="logos.NotDopplerButton",
        rel_script_path="logos/NotDopplerButton.as",
        summary="Replace Preloader plaque with Duke Nguyen gold plate; hide all other NotDoppler/MoreGames badges & wooden frames; keep Game.running guard",
        transform=_patch_notdoppler_button,
        must_contain=(
            "DUKE NGUYEN",
            "Firmware & Systems",
            "https://anhducad1111.github.io",
            "notDopplerLogoLink",
            "interfaces::Preloader",
            "visible = false;",
            "mouseEnabled = false;",
            "mouseChildren = false;",
            "Event.FRAME_CONSTRUCTED",
            "Event.ENTER_FRAME",
            "if(Game.running)",
        ),
        must_not_contain=("notdoppler.com",),
    ),
    PatchSpec(
        patch_id="C5",
        layer="B+C+D",
        tier=4,
        class_name="src.Main",
        rel_script_path="src/Main.as",
        summary="Init NO_SCALE viewport, skip NotDoppler splash, expand preloader/SoulGame backgrounds, handle RESIZE, register rsTrainer bridge",
        transform=_patch_main,
        must_contain=(
            "Global.initViewport();",
            "Screen.expandContainerBackgrounds(this.preloader,this._preloaderMetrics);",
            "Screen.expandContainerBackgrounds(this._soulGameLogo,this._soulGameMetrics);",
            "this._playLogoSoulGame();",
            'ExternalInterface.addCallback("rsTrainer",this._handleTrainer);',
            "private function _onStageResize(",
            "private function _handleTrainer(",
            '"setGodMode"',
            '"unlockAll"',
            '"setWidescreen"',
        ),
        must_not_contain=(
            "stage.addChild(logo);",
            "stage.addChild(this._intro);",
            "this.preloader.scrollRect",
            "this._soulGameLogo.scrollRect",
            "new NotDopplerLogo()",
            "notdoppler.com",
        ),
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

    repo_root = Path(__file__).resolve().parents[2]
    candidates = [repo_root / "tools" / "ffdec" / "ffdec.jar", *DEFAULT_FFDEC_CANDIDATES]
    for candidate in candidates:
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
    with tempfile.TemporaryDirectory(prefix="rs1_swf_verify_") as tmp_name:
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
    """Export baseline classes, apply tiered FFDec -replace passes, and verify output."""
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

    with tempfile.TemporaryDirectory(prefix="rs1_swf_build_") as tmp_name:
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

        tiers: dict[int, list[tuple[PatchSpec, Path]]] = {}
        print(f"[2/4] Applying {len(PATCHES)} surgical AS3 patches (Layers A, B, C, D)...")
        for spec in PATCHES:
            orig_as = export_dir / "scripts" / spec.rel_script_path
            if not orig_as.is_file():
                raise FileNotFoundError(f"Exported baseline script missing: {orig_as}")
            raw_text = orig_as.read_text(encoding="utf-8")
            patched_text = spec.transform(raw_text)
            dest_as = patched_dir / spec.rel_script_path
            dest_as.parent.mkdir(parents=True, exist_ok=True)
            dest_as.write_bytes(patched_text.replace("\n", "\r\n").encode("utf-8"))
            tiers.setdefault(spec.tier, []).append((spec, dest_as))
            print(f"      - [{spec.patch_id}|L{spec.layer}|T{spec.tier}] {spec.class_name}: {spec.summary}")

        print(f"[3/4] Recompiling patched AS3 classes via FFDec -replace ({len(tiers)} dependency tiers)...")
        current_swf = input_resolved
        for tier_idx in sorted(tiers.keys()):
            tier_items = tiers[tier_idx]
            replace_args: list[str] = []
            for spec, dest_as in tier_items:
                replace_args.extend([spec.class_name, str(dest_as)])
            next_swf = tmp_dir / f"rogue-soul-1-game.tier{tier_idx}.swf"
            print(f"      - Tier {tier_idx}: compiling {len(tier_items)} class(es)...")
            run_ffdec(
                ffdec_jar,
                ["-replace", str(current_swf), str(next_swf), *replace_args],
                f"replace-tier-{tier_idx}",
            )
            if not next_swf.is_file():
                raise RuntimeError(f"FFDec -replace tier {tier_idx} produced no output SWF.")
            current_swf = next_swf

        print("[4/4] Verifying AS3 script count and re-decompiled bytecode...")
        script_count = verify_patched_swf(
            ffdec_jar=ffdec_jar,
            patched_swf=current_swf,
            patches=PATCHES,
            export_dest=export_verified_dir,
        )

        output_resolved.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(current_swf, output_resolved)

    orig_sha_after = sha256_file(input_resolved)
    if orig_sha_after != orig_sha_before:
        raise RuntimeError("CRITICAL: Original SWF hash changed during build!")

    patched_sha = sha256_file(output_resolved)
    return orig_sha_before, patched_sha, script_count


def parse_args(argv: list[str]) -> argparse.Namespace:
    repo_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(
        description="Build patched widescreen/trainer web SWF for Rogue Soul 1 from roguesoul.swf."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=repo_root / "roguesoul.swf",
        help="Path to the unmodified archival SWF (never modified).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=repo_root / "web" / "public" / "game" / "rogue-soul-1-game.swf",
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
    print(f"  Patches OK   : {len(PATCHES)}/{len(PATCHES)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
