Offline 3D for the Printer Simulator
====================================
The simulator loads Three.js (r128) from this folder first, then from the internet (cdnjs / jsDelivr).
To make the 3D view work with no internet (for example at a demo), download this file once:

  https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js

and save it here as:  vendor/three.min.js

No rebuild is needed. Reload the Simulator page. If Three.js cannot be loaded at all, the page shows a 2D top view instead.
