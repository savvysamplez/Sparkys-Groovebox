# Pictures in MilkDrop presets

## Disk textures and syntax

In MilkDrop 2, a shader declaration `sampler sampler_logo;` looks for `logo` in MilkDrop's `textures` folder (the guide also describes the preset's folder as a fallback in practice; this can vary by host/version). The extension is omitted: MilkDrop tries JPG, DDS, PNG, TGA, BMP, then DIB. It matches the stem in the sampler name; `float4 texsize_logo;` supplies `(width,height,1/width,1/height)`. Declare these above `shader_body`, then sample with `tex2D(sampler_logo, uv)`. Prefixes select filtering/addressing: `fw` = bilinear + wrap (default), `fc` = bilinear + clamp, `pw` = point + wrap, `pc` = point + clamp. `rand00` through `rand15` are special random slots; `sampler_rand00` picks a texture, and `sampler_rand00_mark` restricts the random choice to names beginning `mark`. Ordinary `.milk` files refer to disk images; MilkDrop 3's newer sprite UI can save up to three sprite images in the preset file, a separate feature from shader samplers. [MilkDrop 2 authoring guide](https://www.geisswerks.com/hosted/milkdrop2/milkdrop_preset_authoring.html) [MilkDrop 3 README](https://github.com/milkdrop2077/MilkDrop3/blob/main/README.md)

## Transparency, SVG, and shapes

PNG is an accepted MilkDrop 2 texture format, but the basic authoring guide does not establish reliable alpha compositing for shader samples; the cited projectM implementation premultiplies PNG alpha, and fully transparent pixels become black. Treat alpha as engine/path-specific and test it. MilkDrop 2/3 documented texture lists do not include SVG. Convert SVG to PNG before loading. MilkDrop custom shape `textured=1` means “map the previous frame’s image,” not a disk image. projectM’s current authoring docs describe an extension `shapecode_N_image=<stem>` that lets a textured shape show a named disk image; MilkDrop ignores this extension. MilkDrop 3 has a distinct sprite feature that can include images in its preset. [MilkDrop guide](https://www.geisswerks.com/hosted/milkdrop2/milkdrop_preset_authoring.html) [projectM texture notes](https://github.com/johnneerdael/ProjectM-Android/blob/main/docs/user-guide/authoring/textures.md) [MilkDrop 3 README](https://github.com/milkdrop2077/MilkDrop3/blob/main/README.md)

## Butterchurn

Butterchurn exposes `visualizer.loadExtraImages(imageData)`, forwarding the supplied image data to its renderer. This is an app-provided image map, not a browser file-path lookup: load/validate the bytes in the host app and provide them before using presets that sample those images. The official source confirms the method but does not document a stable public schema or hard count/size limits. The supplied presets have a picture pack and image data, which is evidence of supported extra images, not a formal limit. WebGL 2 and GPU texture-size/memory limits still apply. [Butterchurn source](https://raw.githubusercontent.com/jberg/butterchurn/master/src/visualizer.js) [Butterchurn README](https://github.com/jberg/butterchurn)

## Missing images

MilkDrop 2 authoring docs describe file lookup but do not specify a portable missing-file result. MilkDrop 3 sprite missing-file behavior is also not clearly documented. projectM’s cited current texture notes say an unmatched named image binds a 1×1 placeholder (not the previous frame); other projectM builds may differ. Butterchurn’s fallback for a missing extra image was not confirmed from its public docs. [MilkDrop guide](https://www.geisswerks.com/hosted/milkdrop2/milkdrop_preset_authoring.html) [projectM texture notes](https://github.com/johnneerdael/ProjectM-Android/blob/main/docs/user-guide/authoring/textures.md)

## Shader patterns (HLSL)

These short examples are original. `uv` is MilkDrop’s current warped coordinate; `uv_orig` is its unwarped coordinate. `aspect.xy` is the screen aspect helper. For a centered fitted image, use a centered UV and scale one axis to preserve image aspect; `texsize_logo.xy` provides image dimensions. The guide also gives a simpler `uv * aspect.xy` fit form. [MilkDrop guide](https://www.geisswerks.com/hosted/milkdrop2/milkdrop_preset_authoring.html)

```hlsl
// center crop / fit-ish mapping; adjust aspect correction for your canvas
float2 p = (uv_orig - 0.5) * aspect.xy + 0.5;
float4 logo = tex2D(sampler_fc_logo, p);
ret = lerp(ret, logo.rgb, logo.a); // alpha if supplied by this path

// bass pulse around center
float s = 1.0 + 0.08 * bass_att;
float2 p = (uv_orig - 0.5) / s + 0.5;
ret = tex2D(sampler_fc_logo, p).rgb;

// spin around center
float a = time * 0.4;
float2 d = uv_orig - 0.5;
float2 p = float2(cos(a)*d.x - sin(a)*d.y,
                  sin(a)*d.x + cos(a)*d.y) + 0.5;
ret = tex2D(sampler_fc_logo, p).rgb;

// tile: wrap sampler
ret = tex2D(sampler_fw_logo, uv_orig * 4.0).rgb;

// warp shader: mix logo into feedback so subsequent frames trail it
float3 old = tex2D(sampler_main, uv).rgb;
float3 mark = tex2D(sampler_fc_logo, uv_orig).rgb;
ret = lerp(old, mark, 0.12) * 0.985;
```

The last sample must contribute to `ret` in the warp shader for the image to enter the feedback canvas and leave trails; the composite shader can also overlay a logo without feeding it back. Use premultiplied-alpha-aware blending if the engine provides alpha; MilkDrop shader examples commonly consume RGB only. [MilkDrop guide](https://www.geisswerks.com/hosted/milkdrop2/milkdrop_preset_authoring.html)

## Safely rasterizing an SVG

Treat third-party SVG as untrusted markup. Rasterize it in a maintained, sandboxed renderer with scripts, external resource fetching, links, and animation disabled; impose input-size and output-dimension limits; then save a PNG. Avoid opening it in a privileged browser context or allowing external URLs, embedded scripts, or file references to execute. This security workflow is general SVG handling advice; I did not find a MilkDrop-specific safe-conversion specification. For compatibility, PNG is the practical target. [MDN SVG overview](https://developer.mozilla.org/en-US/docs/Web/SVG) [MilkDrop texture formats](https://www.geisswerks.com/hosted/milkdrop2/milkdrop_preset_authoring.html)
