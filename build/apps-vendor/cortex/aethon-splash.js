/* DATUM shared splash. Icon only, no text. Four styles: 0 assemble, 1 bloom (default), 2 flip, 3 iris.
   The default is fixed - one opening screen per program. Rotation is opt-in: data-rotate="1" on the
   tag, or play({rotate:true}). Pick one with data-style="2" or play({style:2}).
   Usage: <script src="aethon-splash.js"></script> starts it on its own; data-icon, data-bg and
   data-glow are optional. Or call AethonSplash.play({icon:'icon-512.png'}) yourself.
   Plays ~1.5s then fades out (total ~2.1s). It never takes a tap: pointer-events:none for its
   whole life, so the first click reaches the app underneath. It is decoration, not a gate. It keeps moving under prefers-reduced-motion
   (by design, standing rule); it never blocks the app: any error removes the overlay. */
(function(){
  var KEY='aethon_splash_i', N=4;
  var DEFAULT_STYLE=1;   /* bloom: the mark is whole from the first frame - no slices, no reveal clip */
  /* The default mark is INLINE: a background:url(file) has to be fetched and decoded before the first
     overlay frame can contain it, and on a slow device the overlay is up with no mark on it - a blank
     dark window, which is the fault this replaces. This is the same icon-512.png the default used,
     downscaled to 96x96 and carried in the file itself, so the mark cannot be missing. A passed icon
     still wins; it is preloaded with high priority so the same race is as short as it can be. */
  var DEFAULT_MARK='data:image/webp;base64,UklGRgIbAABXRUJQVlA4WAoAAAAQAAAA/wEA/wEAQUxQSFYMAAABsID///o20TepezuB+bohGTJWmFxg1qHBy+7Gghd7KB48ePDgwYMMZs+zACfBe+ist3Aa7KFoO29n9TaV5Hsy6ZL/7/v7/M4aERNAA/4f8P+A/wf8P+D/Af8P+H/A///Bm7PvAZNnOScdOHpInkkbc+SZ1z/xxvIv67bz7m+NvvfS3ZeccLCxyhw/6+ybnvrN5xvjvLfj9R8Hb6w4NMc0DTrxnt83c1LXL6wcZYrSyqoWfsepWb+wcpTxsU2+bUUPp3I8cvdUu7kZes7iBrbCrUvPHmJi0k9c1snWuf2Fo0zLoYFGttoffePMybDro2zNb88wI+Ne7GbrXnGc+Ri3qI+t/fNTzYZjUR9bf3Se3Vg4Xo+zGldPNxMTX4+zOt+ZYh4K72fFvjHELNgva2TllhmF6V+xgosNwoG/YxU3kzG039DFSo4aA0eEFR02BLYbuljVATNQ+hmr22MCbJe3scJdBmDEZ6z0UvxNqGOlx+3wO7aF1V5L6K/qY8WHwJf5Aivfi73BNaz+CuhNqGMBTkDetCYWYLsdeHPaWYIRwv0pMRbhQty5e1mGVbC7NMFCdKLuRpZiZw7oHmUxRgjzfpZjEHMeFmQV5M6KS6IMceW9LMhOO+CmtrIklxPex29jUfrwNuInlmU53Aq+Zlk2ZcHtXRZmmNDuZWl60DYrLo4ysI1pZGk22bCW8RcWZ4iwHmR5VmKtkuWZGAG1IzoEEiGkF61lgfqgFmSJOpF2FEt0ow1oeT+KJEhAD7JIXUA7gUXakIGzkk0yCRLOQyxTF87cLNOGDJgN3yGUIMHcz0Ith9nYmFAabDALsVB9hHInCzUxBmZrpFJNKHezVCtQllUvlbXpKPOyVH0E8qEtUukdg7IgSzVEIB/eKRYnygIs1QiBfHinWNwo87NUN6SDrLhJLF4CuY+luqMEZDlNYvETyD0s1eYikOVsEouPQO5hqTYUoSwqFg+B3MlSbchG2UKxeAjkee1Sqc9CWSVL1U0oXy6VNYTyiQmpOGEWYKGGCOV5W4USGwuzShaqn2C+XCg/ZMJsaEImfTMI5h6WaYBwHpXJD/k4K2OZziCce2WykIAeEclPJUAbnpBI3ElAr2KJ+gnp1RL5MhNpmd0C6Z5ISHexQL0E9aBA3rdDzbZJHrVFBPUyFmezg7DuEUf8RAJ7WBxeArutSRrvE9rLWJhf5MDNI4z1owjuYVm0HEZwtzWJIn4c4b2MRekhwHtEESTEhySxwA65ekEssBPih7EcF9gJ8i45LLAT5n1iWGAn0FdL4SUbob5BCHcQ7EtZhIlLCfduEcTcBHyfBNrnEPJDAqg7nKAfVV/NYIJ+WpvylmYS9ktZ8X3XEvrLFddyLMG/Sm1/Hk34Dyjt2QwygNUK21FBRrBeXX8eTUYwv09VPXdlkBksZUXXTiJTWK6mvoezyRi6lVT3CzKIHgUlns0jkxhQT83BZBbDqtl2sY0MY0QtiVcHk3GsV8o3R5F5TO9VyM9uGxnIUlbmjuszyUhOVUX34yVkKF1qaHlkBBlLtwo23FRIBrPK+r66IIOMptfqaioIzsMmzj55XuUVN9512/VXXHjWGa6ZjqLU8ltaz9LDCcelcy66d+mK2u3cr111a8LBu86enJsSQQvb8dAIAvGoeU+siXFybvw0eN3J+6clV8iyvr8ylxCcdeT1b6znpP/+tYsnJFG1Na198EBCcObR/r8lOFW3vXXzUVnJEbGglgVzbARg+8xnN3Oqt31w89T0vVdrNd2/m5tNALbNfHYzW2TbBzdPTds7Gy0l/vHFBYTgnPP/wNa67ZUTM/ZCs4VErhlGED746Sa24KZFp2VZW9OblwwjDDsW9LBVty77ZW6/xCyg7w93O9MIxFN+HWdL71zmsu8Zp/qGV+cXEYwLn4uz9W98+EDriK184IQCQvI5m1mRf7xqyO5kp0rLB7fOyCIsH/QJK7T3nV9l7qI46WLRpbecPIbwnHFbjBX7w9UFSdfz9et3znXYCdOTv2QFtwbGE9GwpOj99te+eQdlEK7znoyzmhPvHEOl/df27Uev3XfZyYcNInyPXMUKr71l+c4/fueNRS88cbPn8ovOnXeaa5Yjl3B+3A5WevznM20E/YxHEqz8P02H3ksswt8dCLvMZSzF5wZhLvdTluO2i2yAy6thUdYcDLfiGhZm78O5WCv+G8tz3XCkFfyZJdp8iQ1maZ+wUFcegLIlLNebMeZnyUYcAKti2XbdZEeXs0c4zJGDsLX/VpZv17U2YOV/zyL+eCSugizkpgtQdTzLeUk+pEo2C4p/nIGoAIu670Y8lfXJijmUAyb7X1ncUQeWPCzwllOQNKxNYpy4x4ajMAv9ncEoOpLF/s14ENXIjbdOhlAFS75jLoDsX4mOE7fgp4qlvygTPAWN4uNVQ7DjYQ38cjR0vtEBXrc/cFysh40TcRPWBG6ag5pRvbrAsVNA42N97L0UMmnrNILjlyLGzVoZnw+YkF5w70lwyW/VDO46CS1u1s6uWWAJ6Qe3TYZKfquG8PbJSHGzln43FChhPeHVGThp0hR+GSZlrK1elHj0JT4PJGF94c4yiGQ2aQw37oOQctbaFRkA8ekNBwFSrTlciY963ek4Ah05cd3htfuAw8n6u8KOjSoNYi82gjrUPQkaNTrE0UxktGkR+4BRzHrcPQkXEzSJo5mwKNcl9sOiUptiB6PCq01cjYqAPrELFGGN+iYLE59rFHsxUatTrUMhUa9TvBASDVrVNwkRzVrFYUTE9IpnAYI1ezkesnWLXXAYpl1ROBRrF1egIVu/Imgg/WInGmL6FUZDg34lHGCo1y8OgqFWwzpLsBDVMPZgYZWORbEQ0jEug0JAywJQ8GhZYwYS3FrGFUgo17MwEkr1rDkTCNl6xi4gULOeBZEQ0bONNiAE9YydQKjSND8QnJpWC4RiTeNSHFCDprmBUK1pASA8pmlRILgVFH9cAvHBOBgUV07dNKoXAFfggGoVk3guj6haAn4gLFTLB+OIiAISCAOhUiU/nUA79UigFgil6lh7STrt3CWBvnwcUL0iNl2VSbsulQA7gbBQCV9fkkW7m9YigUogVCig+gTa04gE/ECg/HPf6bayjqCD9jwggTASiKjoot/3WtQP1xZTf7olEAEDEZWcHWq2nPbFx9qpfydIoB4P/3r8s2ut5INz86jf7Y0CiGGCiCZc/XarFTSHzi6kvVotAC5Gxb/O8K3oSKmVDxxNe90ngTJk/KvD/fDH21Og4f17jsumZHRJ4ER07HTsGfe9tzlZtq1ZcsfJwyhps2ICcENkp8OOu/T+xSvq+q+xZtGdZ00rpGSvFkAlTnadO2TMQZNnuuaed9l1d9x2zcXzT5k9ZcKoEkpVjwCq8GKxZQLwgM+2Vn1e8NFC9fnQ51afH30Frcrzoo8WKs8DP5fyquCX0aC6SvhRUHVu/JWrzoU/W4PijsQfeRVXagAG9yqtN90AUEhpDWQCy5UWNQK2r1UWNgJUpbKAGcjtUFiVGSC/wpyGYESnsuK5hoACyqonUziiV1XVxoAWqspvDg5MKMptDiispkSRQRjXp6QomcSgkgJGYd8uFbmMAvkVFMsyC0UN6llOhtGjHq9pyP5ZNYn9TQOVqyZC5nGhYjwGYvA2pST2NRBUqZQIGcnPVOIxE46YOjpLzAT51BEkQ2lfo4qEw1TQ+B2KqCZz6VaEy2DQQiX80WYy8n5SQQUZTWe39X1JhtNjfS7TQWGrW07Gs7jO4srNB03tsbRqMqFVVhZzGBFaaGE+MqO531hWbZYhoZEbrMpFxnRiizWFyaAe22NFbaNMCl0Qt6AzyKx6rCdIpjVgNV/nGhf7S9bSfQiZV3vIUjxkYtPfs5AlZGaz37OMT9INDWWvsIivCsjY5v/ZEjaOIIOb97EFtB5KRjcrnHJds8jwpi9Nsa6TyPjank+p3pPIBD+UQr3zyQx7E6kSn0+m+PSO1OieS+b48I2psHUGmeQRf02+n8aTWc4NJ9uqIWSabQ8m1+JsMtDX9SVPZyWZ6aNbkuX7iWSqHbXJ8WYBmevC15PhWjLb57btregkMt37/Xmv9PgyyHxnPJrov+gkMuPHbOgvHxnz4mX9kVhWSibd3bRHq6eQYR/5ye59eyoZ+Cvad/XzpWTmSz/bybfnpZGpt13extF5djL5pXNpwP8D/h/w/4D/B/w/4P8B/w/4/9/yAVZQOCCGDgAAsG8AnQEqAAIAAj4xGItEIiGikSjsNCgDBLO3clQPOCNA5G8DDgP0A/gE+J4A/QD+AaAB/ALX/y5b0XHv6z+WXj8UJ6J+JP5M9Ipp32X/dv+wdM4bn0a9Nfuf8f/bH/B////xfAB+QHy98wD+FfxD/B/y/9uP8F////t4AP556AP5//J/+P/o/33+Yj+s/4j+ge4D9VfYA/jf84/5Xs5fzv2BfQC/lP+J9V3/H/6n/R/vh9CP8r/x//v/x//Y///0DfyL+k/8v8//kA9SP+Af8v//+4t/AP3e90fr5/PPxD/QD66dE/wl/VW6zXARyW4gVA9lP5n0UfUAfrkGY+mqXVT4oWbDtNUuqnxQs2HaapdVPihZsO01S6qfFCzYdpql1U+KFmw7TVLqp8ULNh2mqXVT4oWbDtNUuqnxQs2HIXu2qPca7yMUxEa23VT4oWbDtNUum/W7rEfXEXJzJrngdQHaapdVPihZcOux3s1U9IVkfDtNUuqnxQs1dk5UTMDKaaqPtXyIqBsO01S6qfEzuJ8pSDYdpJupIZBVLqp8ULNhyF7tjH2w7SYVxfgBsO01S6qfFCszmOChZsJjyYam4rEBsO01S6qfEz7C6912BlMDL/qFQU76fFCzYdpql1UxO6uQH222I+mqXVT4oNP3IuedM3bNWT6cckPT8fAteQrzE4bYGU1U+KFaqvBXd5yJF7Wzo4K3eZbHjeddABerX7xPijagql1U+KFmrOVnx7/ihZa3HJOnRrpyqcizctQFKgbDtNUuqTjoVS6qYVca0knbm5PGAbzKaqfFCzYceHwoWauzhdRuc8kee6cT/b9NUuqnxQst0rIKpb1Jv4OwXXIstrnYdpql1U+EkNGw7HnY9L+iPNU/WVlImIBQs2HaapcBYal03gCQUgw+zsgIZFb6fFCzYdpoABHn6gGalLBjWMOyCi5pEDKaqfFBuAjwsP++6ovnA7+px17jtA2HlfnYdpql1U+KFmwhDkgioFzqDnYdpql1U+KFmw42XTFrofOJla9NJpEDKaqfFCzYdpoPo1NkBx8CgbDtNUuqnxQs2HHImLi1l3zN44GUnLxSoGw7TVLqp8ULNWqykjOaTInet95j6apdVPihZsO01S6pXcRzXrkDKaqfFCzYdpql1U+KFmw7TVLqp8ULNh2mqXVT4oWbDtNUuqnxQs2HaapdVPihZaAA/v44rAAAAAAAAAtrxViQKTjcoCk/Y515oSW6ba+wM7/ivZhJ+ial0bEzwzZJd/pXIQviJR4qAJWuU3LLEsRFos4A1haVHX8LTWMXSCvMkuhGdUCGu8L5lsJf4aR8AzAqukNE0qHdLEjpUF0KjjTDE7QwXfpVSZ6+ZX39G4hsfRtXwVDhFC5jh3lOWgSc2dUQCyLzb/dpRFtNg3d2bookVawdu/6JpMX8rzIq2EiCeAzbR3mjTma0iMPdWxL07ouWvu9GhvnBdlV0zcMccosi/wNimjsuEJ5zoZMbKN0txbzlms2R5h/BIJ2gfUl/YyAAbnLhoBLqWvFRTaFu1aTx/oZTfXKKxcJZkAPOqt3mm6RM2w7yvCPM1/hzEnST5WzXwhqDRoyR9kJSAR+43eyiRoXz2KI0+hro2JCiA1vr1S3Ripzul0xxmswU1HcpevDBS6wRlno+UATmULmPChFndahafxf6h4nSa+v1wlfO1+dDtUZPwmpmIos7QuXGIvDOBW9tnu/tkbaAxMsOuxQHOu0t8EOay5eLf//vrAEM0cenO/EAAS7wOdB4Clo9821P55znrb/mU/LKKcptm+RIxuE0RwG12zSjjiOCcGtvOY6X/o6O2+C035YDYuVWj6OJBf1VmZRE9V8CIWC6UAEm3c6VZh00q0pdaSX3CaL6kIKef459eVzyUBJDE0taVE8ulm+gA/CZke0Zo8Ao6OCAYglqtM6kt9CvE19FNRpn6zlQpalywUvCJX6ZuDgXxC2sF9yKmZbVRYxUdq4CBf6N3OGWg/x9nBBnsEX2ek7uLvC0QAPu+GCZvJ91ajbeXSNz2eKQ6yXVYX/U3xr5eR2/BKhE8d7Jx3s2lx8zAJMDZYxKOwJONpkhtcfYiWu/US6Q8Shao8/qAKPWWFwuYgPQkR8j+G7ACxj6tWOpC/nmvWriMqUJEkNvJDTYN/qfR1sHSXnqyq4lr1WTCvlR+lQrRwYJKKU6zHBdoenWMYu+V6yEMz+30Zu6NGn9xxf//3EKRoBvBaNHDtHczwZD/iD6OY1vOOVAIeYER62EQ07xT3Dnte/s7eWYx3PcqiFex53vHudMp2joyV7Sg/i8zHmcRfg5DOQHzNV4rtozGzw3K5aguCzyEQa6PzjArCXO1yNw+0GjLr/RyKySASV+Tq7wV3EcpIs+8AAgcsrLTMJvhEo//TKrT6pqLegxuY/Tj6bpKSUi/pWJUzpfuXrJnRd/Nh+IeI3nTvuz+VGRv8i9SXw7s44qvqAJWhw0PArAcBJP3JI2pT0Ip2jKET6ZeIk9BFrc8DF8RzCfyzTlJ0zWzRhXDLaoiwx00M4UdQDai0+5DwMoqFFXkqe4JDW67wS9EVupjlRy0i7Cq1f9ldGqP5P9T2gts4I74/6ahf/XL3ot3XtNrS4n5ls+VY41QbJaH5gOv3AkyVPLeh/WZ8hoK9oreaMNbw45Gp37/Q7Rk3Q/noMAn1Hf+pS5Xfeta1uprmeRvfeTjkIqda15o10JNaWnUkUiorX7OEPr9FQJABDVj7Q4+70/5qKhBEvk2gpOMvZCzVzZhm++7/bdDhOKEW4gM0yyO4VEv7bYCJwfu0pfWwH/8heQP/fJnrB9aDFhyJIEfZRh3mYTZvAAD8cWwxz+UHfDUW70XT+AWymVa5C9WuEQ0Dnn0l0psVxQ2SF+Cxyy+EAgLnxnjcw/65NetBTS5qXjapWCRDZFV3CzjP0yGrTSHXRwr2J2+V2QNdrs5tWD1JrzOxoAY9cRY1HQ/3alDImY1L5f9ULDVeeiYR8MmiBIvEWhEmAFQgMctO9AAV3v4fHNqtHixWxrRdEcSiHmtj6ivhUsIJGdkgffUvmLPj0GVJeIAnJhgs5UTSPPGwWs3adD/DXlPxKUIQEk46TKzBvRI9ufc1MefR1HCOl4XsacFTgK+7b7PCdenAIgPVd+l+maxv5gDbwLG/5JehCEkAIh8t8/VOGMYlsi7PuFb24CzStp6ALUC6tl9EUxOXij3HQQ3gU44T8Wv/Mq/ASUKCn4D1X6IhzOEzQ5z5CXJcNfXyXt5lb3JqVNWLjv10ztRO312ajXeLkuWipE6rjvcn1EJwZ9CIwWxzJoUBqBoersMg6UOtPoI3omzEXLuacEzAl5xPTlxhL0I7MhpDwLuEwYRekCcpmUDTC9QwEEQ9Sn//MUxHEPwTdyS2wHVsteHa4JBYUVVHQ7b1ABV8FLvBvwYFv++5mseksQyPr6H6C8p18LXnO1Sad3EBwrvMAFxcGaf5nza4LESCl13ZvHpdRackQBJcfJRWPUpcix0zi+zjud363P5VttOEIKixpyTKD8xwjUSKv125G+x5GI3v+faM4CK1xnhIGl5NlEzrb85sUsdl9cRvAe0qC1UvZofn/gRO07APMZMzLRpqsqOq6CIaafN9K0Syll900Q7Cy7kwfUYMmrH1235a8o3GNpetvaZz9WpW31F78pdCva4K1WaW3zrari0HCaTG4HgzX9n6apndPBc1OwB1Wbq+PusAwX1nRDMgJwjVdfr7j+PYC9Af/hqo1a0Ki/dv78MmZPaWj5Edao6HumNml26V1K9kCKoUv4emdrU63Olz27G4GD2v72yNP+VDcx+rLJvLHZZR0Y0diFYLaaowbbjK6zVPBfwirXu2kkaSICQGaZWLXKEOC8fG+TmzVMq6cAl+Qjaa+kFfnE0OZiAmKDFhIGl5Nldc5PDniJtO0+gRPPdgmlFkdTVsF3av9HKSQdxQQohZ5IU2XgZ/gZem6ykPRNTeFoXeJyLC5mmQfucIA+StIUzVtRKTHuX+N7Ql+3eJKyOQyfYr//P+eeCgLTj0YQ10QY9sqKaiWXTNsFJa6TiL3uC0YfT1O41pajSpCgawZU4AcSa2B82qOG8B+gleCtF15Pl7FMDJabJEAAb7nLTALItxCLQELes3dAGuKDcwIJ7bJt4gPMAEp4AGSSA/YkLR5ots89Zw9242AHQbCzcdxJdmd3je/OegrUy/RSTViy1Dinfs1/XTh+dMCk1DZIEYn9xRqEyU9eCdB8YN+sPrIACLmloBKddaL/rGf//Qw+NE79P9Fqv2uFJjo8HrjR79thW5lWT6Da6zfvaMFscyon/zaxQ7ECjMJlSRILg6lCQEHAFQJtrWn/bnpHOJhI0q1xariF/HAtuv6Ag+Ama076P+PncG14qae1kidYfAsn7knD16H54eESPccmj35iap+LeQ/ft0lAlC4oLU1ZnAEsQB6YVC69n17TBp05KUhphoBCsOI2Ts9HxK6B8z7Z2Y/4mhpmYF2EsBgJGqznXn1s94FA8VBQZNruuIwRshxX1D8ic72oFih7oHY5FEq1ulGEy8zJ7wNKtgA0IqYFhJVwbgMyx699hZwT7N+LfXXDJ7hqfvPXK6FXhULr0SriMKBN48qunPrNbI/HzGEs27niTXSKeeyRiSsuewojN14vbefY3zGKfLunNo6Sy2DKMLpiSH5ctstNp2eabGPJAzE1T53QVNj69YNVaKnUgVNPUqERjxQWpp+nAjmkz98kYj4Jryx58UAAIIIsOS3R6T38xM7vSt1OEYejlf3muzcmotYEDuYMRCAK+UQrMtVM7ZLsJB17TUcFIalLFQ3K410BoIeRM6k1bNbog6g+Qv/g848d0ZhpC/AQRBT1LNnjdmq+Mv7X9f/+dLYl0bUTBT8Jg1669ajb9kwBaQH1ie/EG3ShCAp5O1Fdqpsfl2/xMcAAAAAAAAAAAAAAAA==';
  /* Four variants, one per launch, in order 1-2-3-4-1. The position is kept in localStorage
     under a name that does not change between builds, so a new version never resets the cycle.
     Variants 1-4 come from the animation set when its files are present; until then each one
     plays the built-in drawing of the same variant, so the order and the count are real either way. */
  function next(){var last=-1;try{var v=parseInt(localStorage.getItem(KEY),10);if(v>=0&&v<N)last=v}catch(e){}
    var i=(last+1)%N;try{localStorage.setItem(KEY,String(i))}catch(e){}return i}
  function assetUrl(i){try{var m=window.CORTEX_ANIM;if(!m)return null;
    var phone=innerWidth<=600&&m.mobile;var list=(phone?m.mobile:m.web)||m.web;
    return (list&&list[String(i+1)])||null}catch(e){return null}}
  var cl=function(v,a,b){return Math.max(a,Math.min(b,v))},sg=function(t,a,b){return cl((t-a)/(b-a),0,1)};
  var eo=function(x){return 1-Math.pow(1-x,3)};
  var bk=function(x){var k=1.9;return 1+(k+1)*Math.pow(x-1,3)+k*Math.pow(x-1,2)};
  function playAsset(url,bg,onDone){
    var root=document.createElement('div');
    root.setAttribute('aria-hidden','true');root.setAttribute('data-aethon-splash','1');
    root.style.cssText='position:fixed;inset:0;z-index:2147483000;background:'+(bg||'#000000')+';overflow:hidden;touch-action:manipulation;pointer-events:none;transition:opacity .45s ease;display:grid;place-items:center';
    var v=document.createElement('video');
    v.src=url;v.muted=true;v.playsInline=true;v.autoplay=true;v.setAttribute('playsinline','');v.setAttribute('muted','');
    v.style.cssText='width:100%;height:100%;object-fit:contain;-webkit-mask-image:radial-gradient(closest-side,#000 78%,transparent 100%);mask-image:radial-gradient(closest-side,#000 78%,transparent 100%)';
    root.appendChild(v);document.body.appendChild(root);
    var done=false;
    var finish=function(){if(done)return;done=true;try{root.style.opacity='0';setTimeout(function(){root.remove();onDone&&onDone()},400)}catch(e){}};
    /* the app is already live behind it: nothing waits, a tap goes straight through */
    v.addEventListener('error',function(){document.removeEventListener('pointerdown',finish,true);finish()});
    v.addEventListener('ended',function(){document.removeEventListener('pointerdown',finish,true);finish()});
    try{v.playbackRate=1.9;var pr=v.play();if(pr&&pr.catch)pr.catch(function(){finish()})}catch(e){finish()}
    setTimeout(function(){document.removeEventListener('pointerdown',finish,true);finish()},2100);  /* never hold the app for a clip that runs long */
    return true;
  }
  function play(o){o=o||{};
    var done=false,root,raf,t0,style;
    /* a passed icon is a file, so put it in flight at high priority before the overlay is built */
    if(o.icon){try{if(!document.querySelector('link[data-ae-splash-preload]')){
      var pl=document.createElement('link');pl.rel='preload';pl.as='image';pl.href=o.icon;
      pl.setAttribute('fetchpriority','high');pl.setAttribute('data-ae-splash-preload','1');
      (document.head||document.documentElement).appendChild(pl);}}catch(e){}}
    try{
      /* One opening screen per program: the same variant every launch, because an app that opens
         differently each time reads as unfinished, and a chosen variant has to be reproducible.
         The other three stay in the tree and are switched on, never rotated into by default:
         play({style:2}) picks one, play({rotate:true}) or data-rotate="1" brings the rotation back. */
      var idx=(typeof o.style==='number')?o.style:(o.rotate?next():DEFAULT_STYLE);
      var au=assetUrl(idx);
      if(au&&typeof o.style!=='number'){if(playAsset(au,o.bg,o.onDone))return}
      var bg=o.bg||'#05060a',glowC=o.glow||'rgba(130,140,255,.55)';
      root=document.createElement('div');
      root.setAttribute('aria-hidden','true');root.setAttribute('data-aethon-splash','1');
      root.style.cssText='position:fixed;inset:0;z-index:2147483000;background:'+bg+';overflow:hidden;touch-action:manipulation;pointer-events:none;transition:opacity .45s ease';
      var m=Math.min(innerWidth,innerHeight);
      var S=Math.round(m*.46);
      var glow=document.createElement('div');
      glow.style.cssText='position:absolute;left:50%;top:50%;width:'+(S*1.9)+'px;height:'+(S*1.9)+'px;margin:'+(-S*.95)+'px 0 0 '+(-S*.95)+'px;border-radius:50%;background:radial-gradient(circle,'+glowC+',transparent 62%);opacity:0;pointer-events:none';
      var box=document.createElement('div');
      box.style.cssText='position:absolute;left:50%;top:50%;width:'+S+'px;height:'+S+'px;margin:'+(-S/2)+'px 0 0 '+(-S/2)+'px;perspective:'+(S*2.6)+'px';
      var rings=[0,1].map(function(){var r=document.createElement('div');
        r.style.cssText='position:absolute;left:50%;top:50%;width:'+S+'px;height:'+S+'px;margin:'+(-S/2)+'px 0 0 '+(-S/2)+'px;border-radius:50%;border:2px solid '+(o.ring||'rgba(170,190,255,.7)')+';opacity:0;pointer-events:none';return r});
      var N=idx===0?6:1,ls=[];
      for(var i=0;i<N;i++){var d=document.createElement('div');
        d.style.cssText='position:absolute;inset:0;background:url('+DEFAULT_MARK+') center/contain no-repeat;opacity:0;will-change:transform,opacity'+(N>1?';clip-path:inset(0 '+(100-(i+1)*100/N)+'% 0 '+(i*100/N)+'%)':'');
        box.appendChild(d);ls.push(d)}
      /* a passed icon is an upgrade, not the first paint: the layer is created with the inline mark,
         so it can never be empty, and the file replaces it once it has decoded */
      if(o.icon){try{var up=new Image();up.onload=function(){try{ls.forEach(function(d){d.style.backgroundImage='url('+o.icon+')'})}catch(e){}};up.src=o.icon}catch(e){}}
      root.appendChild(glow);rings.forEach(function(r){root.appendChild(r)});root.appendChild(box);
      document.body.appendChild(root);
      var finish=function(){if(done)return;done=true;cancelAnimationFrame(raf);try{root.style.opacity='0';setTimeout(function(){root.remove();if(o.onDone)o.onDone()},470)}catch(e){}};
      var frame=function(now){
        if(done)return;if(!t0)t0=now;var t=(now-t0)/1000*(o.speed||1);
        var fade=1-sg(t,1.75,2.1);
        if(idx===0){
          ls.forEach(function(d,i){var s=.05+i*.1,r=eo(sg(t,s,s+.7)),dir=i%2?1:-1;
            d.style.opacity=r;d.style.transform='translate('+((1-r)*dir*S*.18)+'px,'+((1-r)*dir*-S*.4)+'px) rotate('+((1-r)*dir*10)+'deg) scale('+(.7+.3*r)+')'});
          var f=sg(t,1.0,1.4);glow.style.opacity=Math.sin(f*Math.PI)*.9;
          rings[0].style.opacity=(f>0&&f<1)?(1-f)*.8:0;rings[0].style.transform='scale('+(1+f*.9)+')';
        }else if(idx===1){
          var r2=sg(t,.05,1.05),e=bk(r2),l=ls[0];l.style.opacity=eo(sg(t,.05,.45));
          l.style.transform='scale('+(.35+.65*e)+')';l.style.filter='blur('+((1-eo(r2))*S*.06)+'px)';
          glow.style.opacity=eo(sg(t,0,.7))*(.5+.3*Math.sin(t*3));
          [.45,.7].forEach(function(s,k){var q=sg(t,s,s+.8);rings[k].style.opacity=(q>0&&q<1)?(1-q)*.8:0;rings[k].style.transform='scale('+(.9+q*1.6)+')'});
        }else if(idx===3){
          var l4=ls[0],ir=sg(t,.05,1.0);
          l4.style.opacity=eo(sg(t,.05,.4));
          l4.style.transform='scale('+(1.45-.45*eo(ir))+')';
          l4.style.clipPath='circle('+((.06+.94*eo(ir))*72)+'% at 50% 50%)';
          l4.style.filter='brightness('+(1+.5*Math.sin(sg(t,.6,1.5)*Math.PI))+')';
          var q4=sg(t,.1,1.1);rings[0].style.opacity=(q4>0&&q4<1)?(1-q4)*.85:0;
          rings[0].style.transform='scale('+(1.5-q4*1.1)+')';
          glow.style.opacity=eo(sg(t,.3,1.2))*.55;
        }else{
          var r3=eo(sg(t,.05,.95)),l3=ls[0];l3.style.opacity=eo(sg(t,.05,.35));
          l3.style.transform='rotateY('+((1-r3)*-100)+'deg) rotateX('+((1-r3)*20)+'deg) scale('+(.8+.2*r3)+')';
          l3.style.clipPath='circle('+((.1+.9*eo(sg(t,.05,.85)))*75)+'% at 50% 50%)';
          var q3=sg(t,.8,1.4);l3.style.filter='brightness('+(1+1.1*Math.sin(q3*Math.PI))+') saturate('+(1+.5*Math.sin(q3*Math.PI))+')';
          glow.style.opacity=eo(sg(t,.55,1.3))*.6;
        }
        box.style.opacity=fade;glow.style.opacity=parseFloat(glow.style.opacity||0)*fade;
        if(t>=2.1){finish();return}
        raf=requestAnimationFrame(frame)};
      raf=requestAnimationFrame(frame);
      setTimeout(finish,3500/(o.speed||1));  /* hard safety: never block the app */
    }catch(err){try{root&&root.remove()}catch(e){}}
  }
  window.AethonSplash={play:play,next:next};
  var cs=document.currentScript;
  /* The tag existing is the whole condition. Requiring data-icon meant a page that loaded this file
     with no attributes got no opening screen at all: no error, no splash, the app just appears. An
     icon, a background and a glow are options, not requirements. */
  if(cs){
    var go=function(){play({icon:cs.getAttribute('data-icon')||undefined,bg:cs.getAttribute('data-bg')||undefined,glow:cs.getAttribute('data-glow')||undefined,
      style:cs.getAttribute('data-style')!==null?parseInt(cs.getAttribute('data-style'),10):undefined,
      rotate:cs.getAttribute('data-rotate')==='1'})};
    if(document.body)go();else document.addEventListener('DOMContentLoaded',go)}
})();
